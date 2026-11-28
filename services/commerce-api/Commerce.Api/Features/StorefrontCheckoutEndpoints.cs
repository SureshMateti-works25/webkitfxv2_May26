using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text.Json;
using Commerce.Api.Audit;
using Commerce.Api.Catalog;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Commerce.Api.Infrastructure;
using Commerce.Api.Orders;
using static Commerce.Api.Orders.StorefrontOrderFulfillment;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class StorefrontCheckoutEndpoints
{
    public static void MapStorefrontCheckoutV1(this WebApplication app)
    {
        var g = app.MapGroup("/api/v1/storefront/checkout");
        g.MapPost("/place-order", PlaceOrder).AllowAnonymous().WithName("StorefrontPlaceOrder");
        g.MapGet("/orders", ListShopperOrders).RequireAuthorization("Shopper").WithName("StorefrontListShopperOrders");
        g.MapGet("/orders/{orderId}", GetOrder).AllowAnonymous().WithName("StorefrontGetOrder");
    }

    private static string? UserId(ClaimsPrincipal user) =>
        user.FindFirstValue(JwtRegisteredClaimNames.Sub)
        ?? user.FindFirstValue(ClaimTypes.NameIdentifier);

    private static async Task<IResult> PlaceOrder(
        PlaceStorefrontOrderRequest body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        IOrderEmailNotifier emailNotifier,
        IOptions<OrderEmailOptions> emailOptions,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(req.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = req.ResolveTenantId(tenantContext)!;

        var idempotencyKey = req.Headers["Idempotency-Key"].FirstOrDefault()?.Trim();
        if (!string.IsNullOrEmpty(idempotencyKey))
        {
            if (idempotencyKey.Length > 128)
                idempotencyKey = idempotencyKey[..128];

            var existingOrder = await db.StorefrontOrders.AsNoTracking()
                .Include(o => o.Lines)
                .FirstOrDefaultAsync(o => o.TenantId == tenantId && o.IdempotencyKey == idempotencyKey, ct);
            if (existingOrder is not null)
            {
                var existingProgression = await FulfillmentStatusLookup.LoadProgressionForOrderAsync(db, tenantId, existingOrder, ct);
                return Results.Ok(StorefrontOrderDtoMapper.ToDto(existingOrder, fulfillmentProgression: existingProgression));
            }
        }
        else
        {
            idempotencyKey = null;
        }

        var email = (body.ShopperEmail ?? "").Trim();
        if (email.Length == 0 || !email.Contains('@'))
            return Results.BadRequest(new { error = "shopperEmail is required." });

        var linesIn = body.Lines ?? [];
        if (linesIn.Count == 0)
            return Results.BadRequest(new { error = "At least one line is required." });

        var productTypeId = (body.ProductTypeId ?? "app_sr").Trim();
        if (productTypeId.Length == 0) productTypeId = "app_sr";

        var canonicalProductTypeId = await CatalogApplicationVertical.ResolveToProductTypeIdAsync(
            db, tenantId, productTypeId, ct);
        var allowedProductTypeIds = await CatalogApplicationVertical.ResolveProductTypeIdsForCatalogFilterAsync(
            db, tenantId, productTypeId, ct);

        var shopperUserId = UserId(req.HttpContext.User);
        var now = DateTimeOffset.UtcNow;
        var orderId = $"ord_{Guid.NewGuid():N}"[..20];

        var productIds = linesIn.Select(l => (l.ProductId ?? "").Trim()).Where(id => id.Length > 0).Distinct().ToList();
        var products = await db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && productIds.Contains(p.Id) && p.Status == "active")
            .ToDictionaryAsync(p => p.Id, ct);

        if (products.Count != productIds.Count)
            return Results.BadRequest(new { error = "One or more products are missing or inactive." });

        var requestedSkuIds = linesIn
            .Select(l => string.IsNullOrWhiteSpace(l.SkuId) ? null : l.SkuId.Trim())
            .Where(id => id is not null)
            .Cast<string>()
            .Distinct()
            .ToList();

        var skusById = requestedSkuIds.Count == 0
            ? new Dictionary<string, Sku>()
            : await db.Skus.AsNoTracking()
                .Where(s => s.TenantId == tenantId && requestedSkuIds.Contains(s.Id) && s.Status == "active")
                .ToDictionaryAsync(s => s.Id, ct);

        var requestedSkuCodes = linesIn
            .Where(l => string.IsNullOrWhiteSpace(l.SkuId) && !string.IsNullOrWhiteSpace(l.SkuCode))
            .Select(l => l.SkuCode!.Trim())
            .Distinct()
            .ToList();

        var skusByProductAndCode = requestedSkuCodes.Count == 0
            ? new Dictionary<(string ProductId, string SkuCode), Sku>()
            : (await db.Skus.AsNoTracking()
                .Where(s => s.TenantId == tenantId && productIds.Contains(s.ProductId) && requestedSkuCodes.Contains(s.SkuCode) && s.Status == "active")
                .ToListAsync(ct))
                .ToDictionary(s => (s.ProductId, s.SkuCode));

        long totalMinor = 0;
        var currency = "INR";
        var orderLines = new List<StorefrontOrderLine>();
        var emailRows = new List<OrderLineEmailRow>();
        var qtyBySkuToReserve = new Dictionary<string, int>(StringComparer.Ordinal);

        foreach (var line in linesIn)
        {
            var productId = (line.ProductId ?? "").Trim();
            if (!products.TryGetValue(productId, out var product))
                return Results.BadRequest(new { error = $"Unknown product: {productId}" });

            var lineProductTypeId = product.ProductTypeId?.Trim();
            if (!string.IsNullOrEmpty(lineProductTypeId)
                && !allowedProductTypeIds.Contains(lineProductTypeId))
            {
                return Results.BadRequest(new { error = $"Product {productId} is not in storefront scope." });
            }

            Sku? resolvedSku = null;
            var rawSkuId = string.IsNullOrWhiteSpace(line.SkuId) ? null : line.SkuId.Trim();
            var rawSkuCode = string.IsNullOrWhiteSpace(line.SkuCode) ? null : line.SkuCode.Trim();
            if (rawSkuId is not null)
            {
                if (!skusById.TryGetValue(rawSkuId, out resolvedSku)
                    || !string.Equals(resolvedSku.ProductId, productId, StringComparison.Ordinal))
                {
                    return Results.BadRequest(new { error = $"Invalid SKU {rawSkuId} for product {productId}." });
                }
            }
            else if (rawSkuCode is not null)
            {
                skusByProductAndCode.TryGetValue((productId, rawSkuCode), out resolvedSku);
            }

            var qty = Math.Clamp(line.Quantity <= 0 ? 1 : line.Quantity, 1, 999);
            var (unit, lineCurrency) = CatalogPricingResolver.ResolveAuthoritativePrice(product, resolvedSku);
            currency = lineCurrency;

            if (resolvedSku is not null)
                qtyBySkuToReserve[resolvedSku.Id] = qtyBySkuToReserve.GetValueOrDefault(resolvedSku.Id, 0) + qty;

            var title = product.TitleDisplay.Trim();
            var vendorCode = CommerceVendorDisplayReader.ResolveVendorCode(product.CommerceJson, product.VendorPortalUserId);

            var lineId = $"ol_{Guid.NewGuid():N}"[..20];
            orderLines.Add(new StorefrontOrderLine
            {
                Id = lineId,
                OrderId = orderId,
                ProductId = productId,
                SkuId = resolvedSku?.Id ?? rawSkuId,
                SkuCode = resolvedSku?.SkuCode ?? rawSkuCode,
                TitleDisplay = title,
                VendorPortalUserId = product.VendorPortalUserId,
                VendorCode = vendorCode,
                Quantity = qty,
                UnitPriceMinor = unit,
                Currency = lineCurrency,
            });

            totalMinor += unit * qty;
            emailRows.Add(new OrderLineEmailRow(
                title,
                resolvedSku?.SkuCode ?? rawSkuCode,
                qty,
                unit,
                lineCurrency,
                vendorCode,
                product.VendorPortalUserId));
        }

        var shippingJson = body.ShippingAddress == null
            ? null
            : JsonSerializer.Serialize(body.ShippingAddress);
        var shippingText = FormatShippingAddress(body.ShippingAddress);

        var isCafe = await FulfillmentStatusLookup.IsCafeVerticalOrderAsync(db, tenantId, productTypeId, ct);
        var orderChannel = isCafe
            ? CafeOrderWorkflow.NormalizeChannel(body.OrderChannel)
            : null;
        var tableCode = isCafe && !string.IsNullOrWhiteSpace(body.TableCode)
            ? body.TableCode.Trim()[..Math.Min(32, body.TableCode.Trim().Length)]
            : null;

        // Never trust client-supplied "captured" status without server-side gateway verification.
        var paymentMethod = (body.PaymentMethod ?? "mock_upi").Trim();
        if (paymentMethod.Length == 0) paymentMethod = "mock_upi";
        var paymentStatus = isCafe && CafeOrderWorkflow.UsesPayAtTableSettlement(orderChannel, body.PaymentStatus)
            ? "pending"
            : paymentMethod.StartsWith("mock", StringComparison.OrdinalIgnoreCase)
                ? "pending_verification"
                : "pending";

        if (isCafe && CafeOrderWorkflow.UsesPayAtTableSettlement(orderChannel, body.PaymentStatus)
            && paymentMethod.Equals("mock", StringComparison.OrdinalIgnoreCase))
        {
            paymentMethod = "pay_at_table";
        }

        var initialFulfillment = isCafe
            ? CafeOrderWorkflow.InitialStatusForChannel(orderChannel)
            : Placed;

        var order = new StorefrontOrder
        {
            Id = orderId,
            TenantId = tenantId,
            ShopperPortalUserId = shopperUserId,
            ShopperEmail = email,
            ShopperName = string.IsNullOrWhiteSpace(body.ShopperName) ? null : body.ShopperName.Trim(),
            ShopperPhone = string.IsNullOrWhiteSpace(body.ShopperPhone) ? null : body.ShopperPhone.Trim(),
            ShippingAddressJson = shippingJson,
            ProductTypeId = canonicalProductTypeId.Length > 64
                ? canonicalProductTypeId[..64]
                : canonicalProductTypeId,
            OrderChannel = orderChannel,
            TableCode = tableCode,
            Status = "placed",
            FulfillmentStatus = initialFulfillment,
            TrackingNote = null,
            StatusUpdatedAt = now,
            PaymentMethod = paymentMethod,
            PaymentStatus = paymentStatus,
            TotalMinor = totalMinor,
            Currency = currency,
            IdempotencyKey = idempotencyKey,
            PlacedAt = now,
            Lines = orderLines,
        };

        await using var tx = db.Database.IsRelational()
            ? await db.Database.BeginTransactionAsync(ct)
            : null;

        if (qtyBySkuToReserve.Count > 0)
        {
            var skuIdsToCheck = qtyBySkuToReserve.Keys.ToList();
            var invRows = await db.InventoryPositions
                .Where(ip => skuIdsToCheck.Contains(ip.SkuId))
                .OrderBy(ip => ip.LocationId)
                .ToListAsync(ct);

            foreach (var (skuId, neededQty) in qtyBySkuToReserve)
            {
                var positions = invRows.Where(ip => ip.SkuId == skuId).ToList();
                // Enforce stock check whenever inventory rows exist for this SKU.
                if (positions.Count == 0) continue;

                var available = positions.Sum(ip => Math.Max(0, ip.OnHand - ip.Reserved));
                if (available < neededQty)
                {
                    if (tx is not null) await tx.RollbackAsync(ct);
                    return Results.Conflict(new
                    {
                        error = $"Insufficient stock for SKU {skuId}. Available: {available}, requested: {neededQty}."
                    });
                }

                var remaining = neededQty;
                foreach (var pos in positions)
                {
                    var free = Math.Max(0, pos.OnHand - pos.Reserved);
                    if (free <= 0) continue;
                    var take = Math.Min(free, remaining);
                    pos.Reserved += take;
                    remaining -= take;
                    if (remaining == 0) break;
                }
            }
        }

        db.StorefrontOrders.Add(order);
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);

        var adminEmails = await db.PortalUsers.AsNoTracking()
            .Where(u => u.TenantId == tenantId && u.Role == "admin" && !u.LoginDisabled)
            .Select(u => u.Email)
            .ToListAsync(ct);

        var configuredAdmins = emailOptions.Value.AdminNotificationEmails ?? [];
        var adminRecipients = adminEmails
            .Concat(configuredAdmins)
            .Where(e => !string.IsNullOrWhiteSpace(e))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(e => new OrderEmailRecipient(e.Trim(), "admin"))
            .ToList();

        var vendorIds = orderLines
            .Select(l => l.VendorPortalUserId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct(StringComparer.Ordinal)!
            .Cast<string>()
            .ToList();

        var vendorUsers = vendorIds.Count == 0
            ? new Dictionary<string, string>()
            : await db.PortalUsers.AsNoTracking()
                .Where(u => u.TenantId == tenantId && vendorIds.Contains(u.Id) && u.Role == "vendor")
                .ToDictionaryAsync(u => u.Id, u => u.Email, ct);

        var vendorRecipients = new Dictionary<string, IReadOnlyList<OrderEmailRecipient>>(StringComparer.Ordinal);
        foreach (var vendorId in vendorIds)
        {
            if (!vendorUsers.TryGetValue(vendorId, out var vendorEmail) || string.IsNullOrWhiteSpace(vendorEmail))
                continue;
            vendorRecipients[vendorId] = [new OrderEmailRecipient(vendorEmail.Trim(), "vendor")];
        }

        var emailCtx = new OrderPlacedEmailContext(
            tenantId,
            orderId,
            email,
            order.ShopperName,
            order.ShopperPhone,
            shippingText,
            order.PaymentMethod,
            order.PaymentStatus,
            currency,
            totalMinor,
            now,
            emailRows);

        await emailNotifier.NotifyOrderPlacedAsync(emailCtx, adminRecipients, vendorRecipients, ct);

        var progression = await FulfillmentStatusLookup.LoadProgressionForOrderAsync(db, tenantId, order, ct);
        return Results.Created($"/api/v1/storefront/checkout/orders/{orderId}", StorefrontOrderDtoMapper.ToDto(order, fulfillmentProgression: progression));
    }

    private static async Task<IResult> ListShopperOrders(
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(req.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = req.ResolveTenantId(tenantContext)!;
        var userId = UserId(req.HttpContext.User);
        if (string.IsNullOrEmpty(userId)) return Results.Unauthorized();

        var orders = await db.StorefrontOrders.AsNoTracking()
            .Include(o => o.Lines)
            .Where(o => o.TenantId == tenantId && o.ShopperPortalUserId == userId)
            .OrderByDescending(o => o.PlacedAt)
            .Take(50)
            .ToListAsync(ct);

        var progression = await FulfillmentStatusLookup.LoadAsync(db, tenantId, FulfillmentStatusLookup.AdminLookupTypeId, ct);
        return Results.Ok(new { items = orders.Select(o => StorefrontOrderDtoMapper.ToDto(o, fulfillmentProgression: progression)).ToList() });
    }

    private static async Task<IResult> GetOrder(
        string orderId,
        string? email,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(req.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = req.ResolveTenantId(tenantContext)!;
        var id = orderId.Trim();
        if (id.Length == 0) return Results.BadRequest();

        var order = await db.StorefrontOrders.AsNoTracking()
            .Include(o => o.Lines)
            .FirstOrDefaultAsync(o => o.TenantId == tenantId && o.Id == id, ct);
        if (order is null) return Results.NotFound();
        var progression = await FulfillmentStatusLookup.LoadAsync(db, tenantId, FulfillmentStatusLookup.AdminLookupTypeId, ct);

        var shopperUserId = UserId(req.HttpContext.User);
        if (!string.IsNullOrEmpty(shopperUserId)
            && string.Equals(order.ShopperPortalUserId, shopperUserId, StringComparison.Ordinal))
        {
            return Results.Ok(StorefrontOrderDtoMapper.ToDto(order, fulfillmentProgression: progression));
        }

        var emailNorm = email?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(emailNorm)
            || !string.Equals(order.ShopperEmail.Trim().ToLowerInvariant(), emailNorm, StringComparison.Ordinal))
        {
            return Results.Json(new { error = "Provide the checkout email as ?email= to view this order." }, statusCode: 403);
        }

        return Results.Ok(StorefrontOrderDtoMapper.ToDto(order, fulfillmentProgression: progression));
    }

    private static string FormatShippingAddress(ShippingAddressDto? addr)
    {
        if (addr is null) return "—";
        var parts = new[]
        {
            addr.Line1,
            addr.Line2,
            addr.City,
            addr.State,
            addr.PostalCode,
            addr.Country,
        }.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!.Trim());
        var text = string.Join(", ", parts);
        return string.IsNullOrWhiteSpace(text) ? "—" : text;
    }

    public sealed class PlaceStorefrontOrderRequest
    {
        public string? ShopperEmail { get; set; }
        public string? ShopperName { get; set; }
        public string? ShopperPhone { get; set; }
        public ShippingAddressDto? ShippingAddress { get; set; }
        public string? ProductTypeId { get; set; }
        /// <summary>Café: dine_in | qr | aggregator.</summary>
        public string? OrderChannel { get; set; }
        public string? TableCode { get; set; }
        public string? PaymentMethod { get; set; }
        public string? PaymentStatus { get; set; }
        public List<PlaceStorefrontOrderLineRequest>? Lines { get; set; }
    }

    public sealed class PlaceStorefrontOrderLineRequest
    {
        public string? ProductId { get; set; }
        public string? SkuId { get; set; }
        public string? SkuCode { get; set; }
        public string? TitleDisplay { get; set; }
        public int Quantity { get; set; }
        public long? UnitPriceMinor { get; set; }
        public string? Currency { get; set; }
    }

    public sealed class ShippingAddressDto
    {
        public string? Line1 { get; set; }
        public string? Line2 { get; set; }
        public string? City { get; set; }
        public string? State { get; set; }
        public string? PostalCode { get; set; }
        public string? Country { get; set; }
    }
}
