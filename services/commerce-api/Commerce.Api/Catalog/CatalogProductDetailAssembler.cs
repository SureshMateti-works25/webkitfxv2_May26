using System.Text.Json;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Commerce.Api.Catalog;

internal sealed record ProductDetailSource(
    string Id,
    string Slug,
    string TitleDisplay,
    string? HeroStorageKey,
    long? MinPriceMinor,
    string? Currency,
    DateTimeOffset? PublishedAt,
    string? CommerceJson,
    string? VendorPortalUserId,
    string? ProductTypeId);

public static class CatalogProductDetailAssembler
{
    public static async Task<ProductDetailDto?> BuildForActiveCatalogAsync(
        CommerceDbContext db,
        string tenantId,
        string? id,
        string? slug,
        string? requiredProductTypeId,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(id) && string.IsNullOrWhiteSpace(slug))
            return null;

        var tid = string.IsNullOrWhiteSpace(requiredProductTypeId) ? null : requiredProductTypeId.Trim();
        if (tid is { Length: > 64 })
            tid = tid[..64];

        var q = db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Status == "active")
            .Where(p => !string.IsNullOrWhiteSpace(id) ? p.Id == id : p.Slug == slug);
        if (tid is not null)
        {
            var matchIds = await CatalogApplicationVertical.ResolveProductTypeIdsForCatalogFilterAsync(db, tenantId, tid, ct);
            q = q.Where(p => p.ProductTypeId != null && matchIds.Contains(p.ProductTypeId));
        }

        var row = await q
            .Select(p => new ProductDetailSource(
                p.Id,
                p.Slug,
                p.TitleDisplay,
                p.HeroStorageKey,
                p.MinPriceMinor,
                p.Currency,
                p.PublishedAt,
                p.CommerceJson,
                p.VendorPortalUserId,
                p.ProductTypeId))
            .FirstOrDefaultAsync(ct);

        if (row is null)
            return null;

        return await BuildDtoAsync(db, tenantId, row, ct);
    }

    public static async Task<ProductDetailDto?> BuildForActiveCatalogAsync(
        CommerceDbContext db,
        string tenantId,
        string? id,
        string? slug,
        CancellationToken ct)
        => await BuildForActiveCatalogAsync(db, tenantId, id, slug, null, ct);

    public static async Task<ProductDetailDto?> BuildForVendorOwnedProductAsync(
        CommerceDbContext db,
        string tenantId,
        string productId,
        string vendorPortalUserId,
        CancellationToken ct)
    {
        var row = await db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Id == productId && p.VendorPortalUserId == vendorPortalUserId)
            .Select(p => new ProductDetailSource(
                p.Id,
                p.Slug,
                p.TitleDisplay,
                p.HeroStorageKey,
                p.MinPriceMinor,
                p.Currency,
                p.PublishedAt,
                p.CommerceJson,
                p.VendorPortalUserId,
                p.ProductTypeId))
            .FirstOrDefaultAsync(ct);

        if (row is null)
            return null;

        return await BuildDtoAsync(db, tenantId, row, ct);
    }

    private static async Task<ProductDetailDto> BuildDtoAsync(
        CommerceDbContext db,
        string tenantId,
        ProductDetailSource row,
        CancellationToken ct)
    {
        var storefrontSkus = await db.Skus.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.ProductId == row.Id && s.Status == "active")
            .OrderBy(s => s.SkuCode)
            .Select(s => new StorefrontSkuDto(s.Id, s.SkuCode, s.ListPriceMinor, s.CompareAtPriceMinor))
            .ToListAsync(ct);

        var skuCodes = storefrontSkus.Select(s => s.SkuCode).ToList();

        // Product-level media first, then SKU-scoped variant images (same rows the vendor attaches on SKUs).
        var galleryRows = await (
            from pm in db.ProductMedia.AsNoTracking()
            join ma in db.MediaAssets.AsNoTracking() on pm.MediaAssetId equals ma.Id
            join sku in db.Skus.AsNoTracking() on pm.SkuId equals sku.Id into skuJoin
            from sku in skuJoin.DefaultIfEmpty()
            where pm.ProductId == row.Id
                && ma.TenantId == tenantId
                && (pm.SkuId == null || (sku != null && sku.TenantId == tenantId && sku.ProductId == row.Id))
            orderby pm.SkuId == null ? 0 : 1,
                sku != null ? sku.SkuCode : "",
                pm.SortOrder,
                pm.Id
            select new { ma.StorageKey, pm.Role, pm.SortOrder, pm.SkuId, ma.MimeType }
        ).ToListAsync(ct);

        var gallery = galleryRows
            .Select(g => new ProductGalleryImageDto(g.StorageKey, g.Role, g.SortOrder, g.SkuId, g.MimeType))
            .ToList();

        var (angles, colors) = CatalogProductGallerySplit.Split(gallery);

        static bool IsVideoItem(ProductGalleryImageDto g) =>
            (!string.IsNullOrWhiteSpace(g.MimeType) && g.MimeType.StartsWith("video/", StringComparison.OrdinalIgnoreCase))
            || g.StorageKey.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase)
            || g.StorageKey.EndsWith(".webm", StringComparison.OrdinalIgnoreCase)
            || g.StorageKey.EndsWith(".mov", StringComparison.OrdinalIgnoreCase);

        var facetSkuIds = gallery
            .Where(x => !string.IsNullOrWhiteSpace(x.SkuId))
            .Select(x => x.SkuId!)
            .Distinct()
            .ToList();
        var skuOrderRows = await db.Skus.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.ProductId == row.Id && s.Status == "active" && facetSkuIds.Contains(s.Id))
            .OrderBy(s => s.SkuCode)
            .Select(s => new { s.Id, s.SkuCode })
            .ToListAsync(ct);
        var skuGalleryFacets = new List<SkuGalleryFacetDto>();
        foreach (var s in skuOrderRows)
        {
            var swatch = gallery.FirstOrDefault(g =>
                string.Equals(g.SkuId, s.Id, StringComparison.Ordinal) && CatalogProductGallerySplit.IsColorRole(g.Role) && !IsVideoItem(g));
            var fallback = gallery.FirstOrDefault(g =>
                string.Equals(g.SkuId, s.Id, StringComparison.Ordinal) && !IsVideoItem(g))
                ?? gallery.FirstOrDefault(g => string.Equals(g.SkuId, s.Id, StringComparison.Ordinal));
            skuGalleryFacets.Add(new SkuGalleryFacetDto(s.Id, s.SkuCode, swatch?.StorageKey ?? fallback?.StorageKey));
        }

        var primarySlug = await (
                from pc in db.ProductCategories.AsNoTracking()
                where pc.ProductId == row.Id && pc.IsPrimary
                join c in db.LookupValues.AsNoTracking() on pc.CategoryId equals c.Id
                where c.TenantId == tenantId && c.LookupTypeId == ProductCategoryLookup.LookupTypeId
                select c.Code)
            .FirstOrDefaultAsync(ct);

        if (string.IsNullOrWhiteSpace(primarySlug))
        {
            primarySlug = await (
                    from pc in db.ProductCategories.AsNoTracking()
                    where pc.ProductId == row.Id
                    orderby pc.SortOrder, pc.CategoryId
                    join c in db.LookupValues.AsNoTracking() on pc.CategoryId equals c.Id
                    where c.TenantId == tenantId && c.LookupTypeId == ProductCategoryLookup.LookupTypeId
                    select c.Code)
                .FirstOrDefaultAsync(ct);
        }

        (string? BusinessName, string? OutletCode) vendorProfile = default;
        string? vendorProfileJson = null;
        if (!string.IsNullOrWhiteSpace(row.VendorPortalUserId))
        {
            vendorProfileJson = await db.PortalUsers.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.Id == row.VendorPortalUserId)
                .Select(u => u.ProfileJson)
                .FirstOrDefaultAsync(ct);
            vendorProfile = CommerceVendorDisplayReader.ResolveFromProfile(vendorProfileJson);
        }

        var vendorCode = CommerceVendorDisplayReader.ResolveVendorCode(row.CommerceJson, null)
            ?? vendorProfile.OutletCode
            ?? (string.IsNullOrWhiteSpace(row.VendorPortalUserId) ? null : row.VendorPortalUserId.Trim());
        var vendorDisplayName = CommerceVendorDisplayReader.ResolveVendorDisplayName(row.CommerceJson)
            ?? vendorProfile.BusinessName
            ?? vendorProfile.OutletCode;
        var vendorWhatsappDigits = CommerceVendorDisplayReader.ResolveWhatsappDigits(row.CommerceJson, vendorProfileJson);

        var now = DateTimeOffset.UtcNow;
        var f = CommercePricingCardReader.ReadCard(row.CommerceJson);
        var offerMinor = CommercePricingCardReader.ResolveOfferPriceMinorForCard(f, row.MinPriceMinor);
        var imageIndicators = ProductMerchandisingIndicators.Build(
            row.CommerceJson,
            row.MinPriceMinor,
            f.ListPriceMinor,
            offerMinor,
            f.OfferType,
            f.OfferCardText,
            row.PublishedAt,
            now,
            ProductMerchandisingIndicators.DefaultDetailMax,
            compactCard: false);

        var productSpec = CommerceProductSpecReader.Read(row.CommerceJson);
        var (description, typeAttributes) = ReadDescriptionAndTypeAttributes(row.CommerceJson);

        return new ProductDetailDto(
            row.Id,
            row.Slug,
            row.TitleDisplay,
            row.HeroStorageKey,
            row.MinPriceMinor,
            row.Currency,
            row.PublishedAt,
            f.ListPriceMinor,
            f.OfferType,
            f.OfferCardText,
            offerMinor,
            imageIndicators,
            gallery,
            angles,
            colors,
            vendorCode,
            vendorDisplayName,
            primarySlug,
            skuCodes,
            skuGalleryFacets,
            row.ProductTypeId,
            productSpec,
            storefrontSkus,
            description,
            typeAttributes,
            vendorWhatsappDigits);
    }

    private static (string? Description, IReadOnlyDictionary<string, string>? TypeAttributes) ReadDescriptionAndTypeAttributes(
        string? commerceJson)
    {
        if (string.IsNullOrWhiteSpace(commerceJson))
            return (null, null);

        try
        {
            using var doc = JsonDocument.Parse(commerceJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return (null, null);

            string? description = null;
            if (doc.RootElement.TryGetProperty("description", out var descEl) && descEl.ValueKind == JsonValueKind.String)
            {
                var d = descEl.GetString()?.Trim();
                if (!string.IsNullOrEmpty(d))
                    description = d;
            }

            Dictionary<string, string>? typeAttributes = null;
            if (doc.RootElement.TryGetProperty("typeAttributes", out var taEl) && taEl.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in taEl.EnumerateObject())
                {
                    if (prop.Value.ValueKind != JsonValueKind.String)
                        continue;
                    var val = prop.Value.GetString()?.Trim();
                    if (string.IsNullOrEmpty(val))
                        continue;
                    typeAttributes ??= new Dictionary<string, string>(StringComparer.Ordinal);
                    typeAttributes[prop.Name] = val;
                }
            }

            return (description, typeAttributes);
        }
        catch (JsonException)
        {
            return (null, null);
        }
    }
}
