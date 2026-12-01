using System.Security.Claims;
using Commerce.Api.Audit;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Commerce.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using WebkitFx.Platform.Media;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class MediaEndpoints
{
    private const long MaxImageUploadBytes = 10 * 1024 * 1024; // 10 MB
    private const long MaxVideoUploadBytes = 25 * 1024 * 1024; // 25 MB

    private static readonly HashSet<string> AllowedImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif"
    };

    private static readonly HashSet<string> AllowedVideoExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp4", ".webm", ".mov"
    };

    private static readonly HashSet<string> AllowedMimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
        "video/mp4", "video/webm", "video/quicktime"
    };

    private static string? PortalUserId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? user.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub);

    public static void MapMediaV1(this WebApplication app)
    {
        app.MapPost("/api/v1/media/assets", UploadAsset)
            .RequireAuthorization("VendorOrAdmin")
            .WithName("MediaUploadAsset");

        app.MapGet("/api/v1/media/assets", ListAssets)
            .RequireAuthorization("VendorOrAdmin")
            .WithName("MediaListAssets");

        app.MapGet("/api/v1/products/{productId}/media", ListProductMedia)
            .WithName("MediaListByProduct");
    }

    private static bool IsVideoExtension(string ext) => AllowedVideoExtensions.Contains(ext);

    private static bool MatchesMediaMagicBytes(ReadOnlySpan<byte> header, string ext)
    {
        if (header.Length < 4) return false;
        return ext.ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF,
            ".png" => header[0] == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47,
            ".gif" => header[0] == (byte)'G' && header[1] == (byte)'I' && header[2] == (byte)'F' && header[3] == (byte)'8',
            ".webp" => header.Length >= 12
                       && header[0] == (byte)'R' && header[1] == (byte)'I' && header[2] == (byte)'F' && header[3] == (byte)'F'
                       && header[8] == (byte)'W' && header[9] == (byte)'E' && header[10] == (byte)'B' && header[11] == (byte)'P',
            ".mp4" or ".mov" => header.Length >= 8
                                && header[4] == (byte)'f' && header[5] == (byte)'t' && header[6] == (byte)'y' && header[7] == (byte)'p',
            ".webm" => header[0] == 0x1A && header[1] == 0x45 && header[2] == 0xDF && header[3] == 0xA3,
            _ => false
        };
    }

    private static async Task<IResult> UploadAsset(
        HttpRequest request,
        ITenantContext tenantContext,
        IMediaStorage storage,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var http = request.HttpContext;
        var tenantFail = await TenantGate.RequireTenantAsync(http, tenantContext, audit, ct);
        if (tenantFail is not null)
            return tenantFail;

        var tenantId = request.ResolveTenantId(tenantContext)!;
        var actorId = AuditLogWriter.ActorFromPrincipal(http.User);

        if (!request.HasFormContentType)
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "not_multipart" },
                http,
                ct);
            return Results.BadRequest(new { error = "multipart/form-data required" });
        }

        var form = await request.ReadFormAsync(ct);
        var productIdRaw = form["productId"].ToString();
        var roleRaw = form["role"].ToString();
        var skuIdRaw = form["skuId"].ToString();
        string? skuIdNorm = string.IsNullOrWhiteSpace(skuIdRaw) ? null : skuIdRaw.Trim();

        if (skuIdNorm is not null && string.IsNullOrWhiteSpace(productIdRaw))
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "skuId_requires_productId" },
                http,
                ct);
            return Results.BadRequest(new { error = "productId is required when skuId is set." });
        }

        var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
        if (file is null || file.Length == 0)
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "missing_file" },
                http,
                ct);
            return Results.BadRequest(new { error = "file field required" });
        }

        var ext = Path.GetExtension(file.FileName ?? "").Trim();
        var mime = (file.ContentType ?? "").Split(';')[0].Trim();
        var isVideo = IsVideoExtension(ext);
        var isAllowedExt = AllowedImageExtensions.Contains(ext) || isVideo;
        if (!isAllowedExt || (!string.IsNullOrEmpty(mime) && !AllowedMimeTypes.Contains(mime)))
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "unsupported_media_type", ext, mime },
                http,
                ct);
            return Results.BadRequest(new { error = "Only JPEG, PNG, WebP, GIF images and MP4/WebM/MOV videos are allowed." });
        }

        var maxAllowedBytes = isVideo ? MaxVideoUploadBytes : MaxImageUploadBytes;
        if (file.Length > maxAllowedBytes)
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "file_too_large", bytes = file.Length },
                http,
                ct);
            return Results.BadRequest(new { error = isVideo ? "Video exceeds the 25 MB maximum upload size." : "File exceeds the 10 MB maximum upload size." });
        }

        string? pid = null;
        Product? trackedProduct = null;
        if (!string.IsNullOrWhiteSpace(productIdRaw))
        {
            pid = productIdRaw.Trim();
            trackedProduct = await db.Products
                .FirstOrDefaultAsync(p => p.Id == pid && p.TenantId == tenantId, ct);
            if (trackedProduct is null)
            {
                await audit.RecordAsync(
                    AuditActions.MediaUpload,
                    "failure",
                    tenantId,
                    actorId,
                    "media_asset",
                    null,
                    new { reason = "unknown_product" },
                    http,
                    ct);
                return Results.NotFound();
            }

            var uid = PortalUserId(http.User);
            if (string.IsNullOrEmpty(uid))
                return Results.Unauthorized();

            var isAdmin = http.User.IsInRole("admin");
            if (!isAdmin && (!http.User.IsInRole("vendor") || !string.Equals(trackedProduct.VendorPortalUserId, uid, StringComparison.Ordinal)))
            {
                await audit.RecordAsync(
                    AuditActions.MediaUpload,
                    "failure",
                    tenantId,
                    actorId,
                    "media_asset",
                    null,
                    new { reason = "not_product_owner" },
                    http,
                    ct);
                return Results.Json(
                    new { error = "You can only add images to products owned by your vendor account." },
                    statusCode: StatusCodes.Status403Forbidden);
            }

            if (skuIdNorm is not null)
            {
                var skuOk = await db.Skus.AsNoTracking()
                    .AnyAsync(s => s.Id == skuIdNorm && s.ProductId == pid && s.TenantId == tenantId, ct);
                if (!skuOk)
                {
                    await audit.RecordAsync(
                        AuditActions.MediaUpload,
                        "failure",
                        tenantId,
                        actorId,
                        "media_asset",
                        null,
                        new { reason = "invalid_sku_for_product" },
                        http,
                        ct);
                    return Results.BadRequest(new { error = "skuId does not belong to this product." });
                }
            }
        }

        await using var uploadStream = new MemoryStream((int)Math.Min(file.Length, maxAllowedBytes));
        await file.CopyToAsync(uploadStream, ct);
        uploadStream.Position = 0;

        var header = new byte[Math.Min(16, (int)uploadStream.Length)];
        _ = await uploadStream.ReadAsync(header, ct);
        if (!MatchesMediaMagicBytes(header, ext))
        {
            await audit.RecordAsync(
                AuditActions.MediaUpload,
                "failure",
                tenantId,
                actorId,
                "media_asset",
                null,
                new { reason = "magic_bytes_mismatch", ext },
                http,
                ct);
            return Results.BadRequest(new { error = "Uploaded file content does not match a supported image or video format." });
        }

        uploadStream.Position = 0;
        var stored = await storage.SaveAsync(tenantId, file.FileName ?? $"upload{ext}", file.ContentType, uploadStream, ct);

        var entity = new MediaAsset
        {
            Id = "m_" + Guid.NewGuid().ToString("N")[..12],
            TenantId = tenantId,
            StorageKey = stored.StorageKey,
            MimeType = stored.ContentType ?? file.ContentType ?? "application/octet-stream",
            Bytes = stored.Bytes,
            Checksum = null,
            UploadedAt = DateTimeOffset.UtcNow
        };
        db.MediaAssets.Add(entity);

        if (pid is not null)
        {
            var r = string.IsNullOrWhiteSpace(roleRaw) ? "gallery" : roleRaw.Trim();
            if (r.Length > 64)
                r = r[..64];

            db.ProductMedia.Add(new ProductMediaRow
            {
                Id = $"pm_{Guid.NewGuid().ToString("N")[..12]}",
                ProductId = pid,
                SkuId = skuIdNorm,
                MediaAssetId = entity.Id,
                Role = r,
                SortOrder = await db.ProductMedia.CountAsync(x => x.ProductId == pid, ct),
                Locale = null
            });

            if (trackedProduct is not null && !isVideo)
            {
                var heroish = r.Equals("front", StringComparison.OrdinalIgnoreCase)
                    || r.Equals("hero", StringComparison.OrdinalIgnoreCase)
                    || r.Equals("primary", StringComparison.OrdinalIgnoreCase);
                if (heroish || string.IsNullOrWhiteSpace(trackedProduct.HeroStorageKey))
                    trackedProduct.HeroStorageKey = entity.StorageKey;
            }
        }

        await db.SaveChangesAsync(ct);

        await audit.RecordAsync(
            AuditActions.MediaUpload,
            "success",
            tenantId,
            actorId,
            "media_asset",
            entity.Id,
            new
            {
                entity.Bytes,
                entity.MimeType,
                linkedProductId = string.IsNullOrWhiteSpace(productIdRaw) ? null : productIdRaw.Trim(),
                skuId = skuIdNorm,
                mediaRole = string.IsNullOrWhiteSpace(roleRaw) ? null : roleRaw.Trim()
            },
            http,
            ct);

        return Results.Created($"/api/v1/media/assets?tenantId={Uri.EscapeDataString(tenantId)}", new
        {
            entity.Id,
            entity.StorageKey,
            entity.Bytes,
            entity.MimeType,
            entity.UploadedAt,
            PublicUrl = $"/media/{entity.StorageKey}"
        });
    }

    private static async Task<IResult> ListAssets(
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null)
            return tenantFail;

        var tenantId = request.ResolveTenantId(tenantContext)!;
        var list = await db.MediaAssets.AsNoTracking()
            .Where(m => m.TenantId == tenantId)
            .OrderByDescending(m => m.UploadedAt)
            .Select(m => new
            {
                m.Id,
                m.StorageKey,
                m.MimeType,
                m.Bytes,
                m.UploadedAt,
                PublicUrl = $"/media/{m.StorageKey}"
            })
            .ToListAsync(ct);
        return Results.Ok(list);
    }

    private static async Task<IResult> ListProductMedia(
        string productId,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null)
            return tenantFail;

        var tenantId = request.ResolveTenantId(tenantContext)!;
        var ok = await db.Products.AsNoTracking().AnyAsync(p => p.Id == productId && p.TenantId == tenantId, ct);
        if (!ok)
            return Results.NotFound();

        var rows = await (
            from pm in db.ProductMedia.AsNoTracking()
            join ma in db.MediaAssets.AsNoTracking() on pm.MediaAssetId equals ma.Id
            where pm.ProductId == productId && ma.TenantId == tenantId
            orderby pm.SortOrder, pm.Id
            select new
            {
                pm.Id,
                pm.SkuId,
                pm.Role,
                pm.SortOrder,
                pm.Locale,
                Asset = new { ma.Id, ma.StorageKey, ma.MimeType, ma.Bytes, PublicUrl = $"/media/{ma.StorageKey}" }
            }).ToListAsync(ct);

        return Results.Ok(rows);
    }
}
