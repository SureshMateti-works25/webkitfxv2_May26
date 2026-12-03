using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Commerce.Api.Audit;
using Commerce.Api.Catalog;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Commerce.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using WebkitFx.Platform.Media;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class WhatsAppIngestionEndpoints
{
    private const string AdminPolicy = "Admin";
    private const string Tag = "whatsapp-ingestion";

    private sealed class BufferedCloudBatch
    {
        public string TenantId { get; init; } = "t1";
        public string SenderPhone { get; init; } = string.Empty;
        public List<string> Texts { get; } = [];
        public List<(string FileName, string ContentType, byte[] Bytes)> Media { get; } = [];
        public CancellationTokenSource? TimerCts { get; set; }
        public object Sync { get; } = new();
    }

    private static readonly ConcurrentDictionary<string, BufferedCloudBatch> CloudBatches = new();

    public static void MapWhatsAppIngestionV1(this WebApplication app)
    {
        app.MapGet("/api/v1/admin/whatsapp-sources", ListSources)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapPost("/api/v1/admin/whatsapp-sources", UpsertSource)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapDelete("/api/v1/admin/whatsapp-sources/{id}", DeleteSource)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapGet("/api/v1/admin/whatsapp-logs", ListLogs)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        // Option A: Official Meta WhatsApp Cloud API Webhook
        app.MapGet("/api/v1/webhooks/whatsapp", VerifyCloudWebhook)
            .WithTags(Tag);

        app.MapPost("/api/v1/webhooks/whatsapp", ReceiveCloudWebhook)
            .WithTags(Tag);

        // Option B (Baileys Group Listener) + Admin Test Ingest
        app.MapPost("/api/v1/webhooks/whatsapp/ingest", IngestMultipartBatch)
            .WithTags(Tag);
    }

    private static string NormalizeDigits(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var digits = new string(raw.Where(char.IsDigit).ToArray());
        if (digits.Length == 10 && digits[0] >= '6' && digits[0] <= '9')
            return "91" + digits;
        return digits;
    }

    private static string NormalizeSourceKey(string sourceType, string rawKey)
    {
        var k = rawKey.Trim();
        return sourceType == "direct_sender" ? NormalizeDigits(k) : k;
    }

    private static async Task<IResult> ListSources(
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var rows = await db.WhatsAppIngestionSources.AsNoTracking()
            .Where(s => s.TenantId == tenantId)
            .OrderByDescending(s => s.UpdatedAt)
            .ToListAsync(ct);

        return Results.Ok(rows);
    }

    public sealed record UpsertSourceBody(
        string? Id,
        string Label,
        string SourceType,
        string SourceKey,
        string VendorPortalUserId,
        string? DefaultCategoryId,
        string? DefaultStatus,
        long PriceMarkupFlatMinor,
        decimal PriceMarkupPercent,
        bool Enabled = true);

    private static async Task<IResult> UpsertSource(
        UpsertSourceBody body,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var sourceType = (body.SourceType ?? "").Trim().ToLowerInvariant();
        if (sourceType is not ("group" or "direct_sender"))
            return Results.BadRequest(new { error = "sourceType must be 'group' or 'direct_sender'." });

        var sourceKey = NormalizeSourceKey(sourceType, body.SourceKey ?? "");
        if (string.IsNullOrWhiteSpace(sourceKey))
            return Results.BadRequest(new { error = "sourceKey (Group JID or WhatsApp phone) is required." });

        var vendorId = (body.VendorPortalUserId ?? "").Trim();
        var vendorExists = await db.PortalUsers.AsNoTracking()
            .AnyAsync(u => u.TenantId == tenantId && u.Id == vendorId, ct);
        if (!vendorExists)
            return Results.BadRequest(new { error = "Selected vendor account was not found." });

        var status = string.Equals(body.DefaultStatus?.Trim(), "active", StringComparison.OrdinalIgnoreCase)
            ? "active"
            : "draft";
        var now = DateTimeOffset.UtcNow;

        WhatsAppIngestionSource? entity = null;
        if (!string.IsNullOrWhiteSpace(body.Id))
        {
            entity = await db.WhatsAppIngestionSources
                .FirstOrDefaultAsync(s => s.Id == body.Id && s.TenantId == tenantId, ct);
        }
        entity ??= await db.WhatsAppIngestionSources
            .FirstOrDefaultAsync(s => s.TenantId == tenantId && s.SourceType == sourceType && s.SourceKey == sourceKey, ct);

        if (entity is null)
        {
            entity = new WhatsAppIngestionSource
            {
                Id = "was_" + Guid.NewGuid().ToString("N")[..10],
                TenantId = tenantId,
                CreatedAt = now
            };
            db.WhatsAppIngestionSources.Add(entity);
        }

        entity.Label = string.IsNullOrWhiteSpace(body.Label) ? sourceKey : body.Label.Trim()[..Math.Min(160, body.Label.Trim().Length)];
        entity.SourceType = sourceType;
        entity.SourceKey = sourceKey;
        entity.VendorPortalUserId = vendorId;
        entity.DefaultCategoryId = string.IsNullOrWhiteSpace(body.DefaultCategoryId) ? null : body.DefaultCategoryId.Trim();
        entity.DefaultStatus = status;
        entity.PriceMarkupFlatMinor = Math.Max(0, body.PriceMarkupFlatMinor);
        entity.PriceMarkupPercent = Math.Max(0m, body.PriceMarkupPercent);
        entity.Enabled = body.Enabled;
        entity.UpdatedAt = now;

        await db.SaveChangesAsync(ct);
        return Results.Ok(entity);
    }

    private static async Task<IResult> DeleteSource(
        string id,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var entity = await db.WhatsAppIngestionSources
            .FirstOrDefaultAsync(s => s.Id == id && s.TenantId == tenantId, ct);
        if (entity is null) return Results.NotFound();

        db.WhatsAppIngestionSources.Remove(entity);
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> ListLogs(
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var rows = await db.WhatsAppIngestionLogs.AsNoTracking()
            .Where(l => l.TenantId == tenantId)
            .OrderByDescending(l => l.CreatedAt)
            .Take(40)
            .ToListAsync(ct);

        return Results.Ok(rows);
    }

    private static IResult VerifyCloudWebhook(HttpRequest request, IConfiguration config)
    {
        var mode = request.Query["hub.mode"].ToString();
        var token = request.Query["hub.verify_token"].ToString();
        var challenge = request.Query["hub.challenge"].ToString();
        var expectedToken = config["WhatsApp:VerifyToken"] ?? Environment.GetEnvironmentVariable("WHATSAPP_VERIFY_TOKEN") ?? "";

        if (mode == "subscribe" && !string.IsNullOrEmpty(expectedToken) && string.Equals(token, expectedToken, StringComparison.Ordinal))
            return Results.Text(challenge, "text/plain");

        return Results.StatusCode(StatusCodes.Status403Forbidden);
    }

    private static async Task<IResult> ReceiveCloudWebhook(
        HttpRequest request,
        IConfiguration config,
        IServiceScopeFactory scopeFactory,
        CancellationToken ct)
    {
        using var doc = await JsonDocument.ParseAsync(request.Body, cancellationToken: ct);
        var root = doc.RootElement;
        if (!root.TryGetProperty("entry", out var entries) || entries.ValueKind != JsonValueKind.Array)
            return Results.Ok(new { received = true });

        var tenantId = request.Headers["X-Tenant-Id"].FirstOrDefault()?.Trim();
        if (string.IsNullOrWhiteSpace(tenantId)) tenantId = "t1";
        var accessToken = config["WhatsApp:AccessToken"] ?? Environment.GetEnvironmentVariable("WHATSAPP_ACCESS_TOKEN") ?? "";

        foreach (var entry in entries.EnumerateArray())
        {
            if (!entry.TryGetProperty("changes", out var changes) || changes.ValueKind != JsonValueKind.Array)
                continue;
            foreach (var change in changes.EnumerateArray())
            {
                if (!change.TryGetProperty("value", out var val) || val.ValueKind != JsonValueKind.Object)
                    continue;
                if (!val.TryGetProperty("messages", out var msgs) || msgs.ValueKind != JsonValueKind.Array)
                    continue;

                foreach (var msg in msgs.EnumerateArray())
                {
                    var from = msg.TryGetProperty("from", out var fEl) ? NormalizeDigits(fEl.GetString()) : "";
                    if (string.IsNullOrWhiteSpace(from)) continue;

                    var msgType = msg.TryGetProperty("type", out var tEl) ? tEl.GetString() ?? "" : "";
                    var batchKey = $"{tenantId}:direct:{from}";
                    var batch = CloudBatches.GetOrAdd(batchKey, _ => new BufferedCloudBatch
                    {
                        TenantId = tenantId,
                        SenderPhone = from
                    });

                    var flushNow = false;
                    if (msgType == "text" && msg.TryGetProperty("text", out var textObj))
                    {
                        var body = textObj.TryGetProperty("body", out var bEl) ? bEl.GetString() ?? "" : "";
                        if (string.Equals(body.Trim(), "DONE", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(body.Trim(), "PUBLISH", StringComparison.OrdinalIgnoreCase))
                        {
                            flushNow = true;
                        }
                        else if (!string.IsNullOrWhiteSpace(body))
                        {
                            lock (batch.Sync) batch.Texts.Add(body);
                        }
                    }
                    else if ((msgType == "image" || msgType == "video") && !string.IsNullOrWhiteSpace(accessToken))
                    {
                        if (msg.TryGetProperty(msgType, out var mediaObj))
                        {
                            var mediaId = mediaObj.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                            var mime = mediaObj.TryGetProperty("mime_type", out var mEl) ? mEl.GetString() ?? "" : "";
                            var caption = mediaObj.TryGetProperty("caption", out var cEl) ? cEl.GetString() : null;
                            if (!string.IsNullOrWhiteSpace(caption))
                            {
                                lock (batch.Sync) batch.Texts.Add(caption);
                            }
                            if (!string.IsNullOrWhiteSpace(mediaId))
                            {
                                var downloaded = await DownloadMetaMediaAsync(mediaId, mime, accessToken, ct);
                                if (downloaded is not null)
                                {
                                    lock (batch.Sync) batch.Media.Add(downloaded.Value);
                                }
                            }
                        }
                    }

                    ScheduleCloudBatchFlush(batchKey, batch, scopeFactory, flushNow ? 200 : 45_000);
                }
            }
        }

        return Results.Ok(new { received = true });
    }

    private static void ScheduleCloudBatchFlush(
        string batchKey,
        BufferedCloudBatch batch,
        IServiceScopeFactory scopeFactory,
        int delayMs)
    {
        lock (batch.Sync)
        {
            batch.TimerCts?.Cancel();
            batch.TimerCts?.Dispose();
            var cts = new CancellationTokenSource();
            batch.TimerCts = cts;
            _ = Task.Run(async () =>
            {
                try
                {
                    await Task.Delay(delayMs, cts.Token);
                    if (!CloudBatches.TryRemove(batchKey, out var ready))
                        return;
                    using var scope = scopeFactory.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
                    var storage = scope.ServiceProvider.GetRequiredService<IMediaStorage>();
                    var scopedConfig = scope.ServiceProvider.GetRequiredService<IConfiguration>();
                    var combinedText = string.Join("\n", ready.Texts);
                    await ProcessIngestionBatchAsync(
                        db,
                        storage,
                        scopedConfig,
                        ready.TenantId,
                        "direct_sender",
                        ready.SenderPhone,
                        ready.SenderPhone,
                        combinedText,
                        ready.Media,
                        CancellationToken.None);
                }
                catch (OperationCanceledException)
                {
                    // Debounced by a newer message in the same forward batch.
                }
            });
        }
    }

    private static async Task<(string FileName, string ContentType, byte[] Bytes)?> DownloadMetaMediaAsync(
        string mediaId,
        string mimeType,
        string accessToken,
        CancellationToken ct)
    {
        try
        {
            using var client = new HttpClient();
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            var metaRes = await client.GetAsync($"https://graph.facebook.com/v21.0/{Uri.EscapeDataString(mediaId)}", ct);
            if (!metaRes.IsSuccessStatusCode) return null;
            using var metaDoc = await JsonDocument.ParseAsync(await metaRes.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var downloadUrl = metaDoc.RootElement.TryGetProperty("url", out var uEl) ? uEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(downloadUrl)) return null;

            var bytes = await client.GetByteArrayAsync(downloadUrl, ct);
            var ext = mimeType.Contains("mp4", StringComparison.OrdinalIgnoreCase) ? ".mp4"
                : mimeType.Contains("png", StringComparison.OrdinalIgnoreCase) ? ".png"
                : mimeType.Contains("webp", StringComparison.OrdinalIgnoreCase) ? ".webp"
                : ".jpg";
            var ctOut = string.IsNullOrWhiteSpace(mimeType) ? "image/jpeg" : mimeType.Split(';')[0].Trim();
            return ($"wa_{mediaId}{ext}", ctOut, bytes);
        }
        catch
        {
            return null;
        }
    }

    private static async Task<IResult> IngestMultipartBatch(
        HttpRequest request,
        IConfiguration config,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IMediaStorage storage,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var configuredSecret = config["WhatsApp:IngestSecret"] ?? Environment.GetEnvironmentVariable("WHATSAPP_INGEST_SECRET") ?? "";
        var providedSecret = request.Headers["X-WhatsApp-Ingest-Secret"].FirstOrDefault() ?? "";
        var isAdminJwt = request.HttpContext.User.Identity?.IsAuthenticated == true && request.HttpContext.User.IsInRole("admin");
        var secretOk = !string.IsNullOrEmpty(configuredSecret) && string.Equals(providedSecret, configuredSecret, StringComparison.Ordinal);

        if (!isAdminJwt && !secretOk)
            return Results.Unauthorized();

        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        if (!request.HasFormContentType)
            return Results.BadRequest(new { error = "multipart/form-data required" });

        var form = await request.ReadFormAsync(ct);
        var sourceType = (form["sourceType"].ToString() ?? "group").Trim().ToLowerInvariant();
        var sourceKey = NormalizeSourceKey(sourceType, form["sourceKey"].ToString() ?? "");
        var senderPhone = NormalizeDigits(form["senderPhone"].ToString());
        var text = form["text"].ToString() ?? "";

        var media = new List<(string FileName, string ContentType, byte[] Bytes)>();
        foreach (var file in form.Files)
        {
            if (file.Length <= 0 || file.Length > 25 * 1024 * 1024) continue;
            await using var ms = new MemoryStream((int)file.Length);
            await file.CopyToAsync(ms, ct);
            media.Add((file.FileName ?? "upload.jpg", file.ContentType ?? "image/jpeg", ms.ToArray()));
        }

        var (ok, productId, slug, error) = await ProcessIngestionBatchAsync(
            db, storage, config, tenantId, sourceType, sourceKey, senderPhone, text, media, ct);

        if (!ok)
            return Results.BadRequest(new { error = error ?? "WhatsApp ingestion failed." });

        return Results.Created($"/api/v1/vendor/products/{productId}", new { productId, slug });
    }

    private static async Task<(bool Ok, string? ProductId, string? Slug, string? Error)> ProcessIngestionBatchAsync(
        CommerceDbContext db,
        IMediaStorage storage,
        IConfiguration config,
        string tenantId,
        string sourceType,
        string sourceKey,
        string? senderPhone,
        string text,
        IReadOnlyList<(string FileName, string ContentType, byte[] Bytes)> media,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var source = await db.WhatsAppIngestionSources.AsNoTracking()
            .FirstOrDefaultAsync(
                s => s.TenantId == tenantId && s.Enabled && s.SourceType == sourceType && s.SourceKey == sourceKey,
                ct);

        // Also allow matching direct_sender by vendor's registered WhatsApp number if no explicit source row exists.
        string? vendorUserId = source?.VendorPortalUserId;
        if (vendorUserId is null && sourceType == "direct_sender" && !string.IsNullOrWhiteSpace(sourceKey))
        {
            var vendors = await db.PortalUsers.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.Role == "vendor" && !u.LoginDisabled)
                .Select(u => new { u.Id, u.ProfileJson })
                .ToListAsync(ct);
            foreach (var v in vendors)
            {
                var digits = CommerceVendorDisplayReader.ResolveWhatsappDigits(null, v.ProfileJson);
                if (string.Equals(digits, sourceKey, StringComparison.Ordinal))
                {
                    vendorUserId = v.Id;
                    break;
                }
            }
        }

        if (string.IsNullOrWhiteSpace(vendorUserId))
        {
            db.WhatsAppIngestionLogs.Add(new WhatsAppIngestionLog
            {
                Id = "wal_" + Guid.NewGuid().ToString("N")[..10],
                TenantId = tenantId,
                SourceId = source?.Id,
                SourceType = sourceType,
                SourceKey = sourceKey,
                SenderPhone = senderPhone,
                Status = "ignored",
                MediaCount = media.Count,
                RawText = text.Length > 1000 ? text[..1000] : text,
                ErrorMessage = $"No enabled vendor mapping found for {sourceType}:{sourceKey}.",
                CreatedAt = now
            });
            await db.SaveChangesAsync(ct);
            return (false, null, null, $"No enabled vendor mapping found for {sourceType}:{sourceKey}.");
        }

        var parsed = WhatsAppSareeParser.Parse(text);
        long? finalPriceMinor = parsed.PriceMinor;
        if (finalPriceMinor.HasValue && source is not null)
        {
            var pctAdded = (long)Math.Round(finalPriceMinor.Value * (source.PriceMarkupPercent / 100m), MidpointRounding.AwayFromZero);
            finalPriceMinor = finalPriceMinor.Value + pctAdded + source.PriceMarkupFlatMinor;
        }

        // Resolve category by parsed keyword or fallback to source.DefaultCategoryId
        string? categoryId = source?.DefaultCategoryId;
        if (!string.IsNullOrWhiteSpace(parsed.CategorySlugHint))
        {
            var matchedCat = await db.LookupValues.AsNoTracking()
                .Where(c => c.TenantId == tenantId
                    && c.LookupTypeId == ProductCategoryLookup.LookupTypeId
                    && c.Code.ToLower() == parsed.CategorySlugHint.ToLower())
                .Select(c => c.Id)
                .FirstOrDefaultAsync(ct);
            if (!string.IsNullOrWhiteSpace(matchedCat))
                categoryId = matchedCat;
        }

        var baseSlug = System.Text.RegularExpressions.Regex
            .Replace(parsed.Title.ToLowerInvariant(), @"[^a-z0-9]+", "-")
            .Trim('-');
        if (baseSlug.Length == 0) baseSlug = "saree";
        if (baseSlug.Length > 96) baseSlug = baseSlug[..96];
        var slug = baseSlug;
        if (await db.Products.AsNoTracking().AnyAsync(p => p.TenantId == tenantId && p.Slug == slug, ct))
            slug = $"{baseSlug}-{Guid.NewGuid().ToString("N")[..4]}";

        var productId = "p_" + Guid.NewGuid().ToString("N")[..12];
        var status = source?.DefaultStatus ?? "draft";

        var commerceObj = new JsonObject
        {
            ["description"] = parsed.Description,
            ["pricing"] = new JsonObject
            {
                ["offerType"] = "none",
                ["offerCardText"] = "",
                ["offerLabel"] = "",
                ["promoEndsAt"] = ""
            },
            ["vendor"] = new JsonObject
            {
                ["vendorCode"] = "",
                ["outletCode"] = ""
            },
            ["tax"] = new JsonObject
            {
                ["hsnCode"] = "",
                ["gstPercent"] = "",
                ["taxCategoryId"] = "",
                ["gstState"] = ""
            },
            ["typeAttributes"] = JsonSerializer.SerializeToNode(parsed.TypeAttributes)
        };

        var product = new Product
        {
            Id = productId,
            TenantId = tenantId,
            VendorPortalUserId = vendorUserId,
            ProductTypeId = "app_sr",
            CommerceJson = commerceObj.ToJsonString(),
            Slug = slug,
            TitleDisplay = parsed.Title,
            SearchText = $"{parsed.Title} {parsed.Description}".ToLowerInvariant(),
            Status = status,
            PublishedAt = status == "active" ? now : null,
            HeroStorageKey = null,
            MinPriceMinor = finalPriceMinor,
            Currency = "INR"
        };
        db.Products.Add(product);

        var firstImage = media.FirstOrDefault(m => !m.ContentType.StartsWith("video/", StringComparison.OrdinalIgnoreCase));
        await AiVisionTagger.EnrichProductAsync(
            product,
            firstImage.Bytes,
            firstImage.ContentType,
            config,
            ct);

        if (!string.IsNullOrWhiteSpace(categoryId))
        {
            db.ProductCategories.Add(new ProductCategory
            {
                ProductId = productId,
                CategoryId = categoryId,
                IsPrimary = true,
                SortOrder = 0
            });
        }

        var skuCode = parsed.SkuCode;
        if (await db.Skus.AsNoTracking().AnyAsync(s => s.TenantId == tenantId && s.SkuCode == skuCode, ct))
            skuCode = $"{skuCode[..Math.Min(54, skuCode.Length)]}-{Guid.NewGuid().ToString("N")[..4]}";

        var sku = new Sku
        {
            Id = "sku_" + Guid.NewGuid().ToString("N")[..10],
            TenantId = tenantId,
            ProductId = productId,
            SkuCode = skuCode,
            Status = "active",
            ListPriceMinor = finalPriceMinor
        };
        db.Skus.Add(sku);

        int sortOrder = 0;
        foreach (var (fileName, contentType, bytes) in media)
        {
            var isVideo = contentType.StartsWith("video/", StringComparison.OrdinalIgnoreCase)
                || fileName.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase)
                || fileName.EndsWith(".webm", StringComparison.OrdinalIgnoreCase)
                || fileName.EndsWith(".mov", StringComparison.OrdinalIgnoreCase);

            await using var ms = new MemoryStream(bytes);
            var stored = await storage.SaveAsync(tenantId, fileName, contentType, ms, ct);
            var asset = new MediaAsset
            {
                Id = "m_" + Guid.NewGuid().ToString("N")[..12],
                TenantId = tenantId,
                StorageKey = stored.StorageKey,
                MimeType = stored.ContentType ?? contentType,
                Bytes = stored.Bytes,
                UploadedAt = now
            };
            db.MediaAssets.Add(asset);

            db.ProductMedia.Add(new ProductMediaRow
            {
                Id = "pm_" + Guid.NewGuid().ToString("N")[..12],
                ProductId = productId,
                SkuId = sku.Id,
                MediaAssetId = asset.Id,
                Role = isVideo ? "video" : (sortOrder == 0 ? "front" : "gallery"),
                SortOrder = sortOrder++,
                Locale = null
            });

            if (!isVideo && string.IsNullOrWhiteSpace(product.HeroStorageKey))
                product.HeroStorageKey = asset.StorageKey;
        }

        db.WhatsAppIngestionLogs.Add(new WhatsAppIngestionLog
        {
            Id = "wal_" + Guid.NewGuid().ToString("N")[..10],
            TenantId = tenantId,
            SourceId = source?.Id,
            SourceType = sourceType,
            SourceKey = sourceKey,
            SenderPhone = senderPhone,
            ProductId = productId,
            Status = "created",
            ParsedTitle = parsed.Title,
            ParsedPriceMinor = finalPriceMinor,
            MediaCount = media.Count,
            RawText = text.Length > 1000 ? text[..1000] : text,
            CreatedAt = now
        });

        await db.SaveChangesAsync(ct);
        return (true, productId, slug, null);
    }
}
