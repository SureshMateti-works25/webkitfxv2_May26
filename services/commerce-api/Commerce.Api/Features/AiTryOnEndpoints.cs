using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Commerce.Api.Audit;
using Commerce.Api.Data;
using Commerce.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using WebkitFx.Platform.Media;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class AiTryOnEndpoints
{
    private const string Tag = "ai-try-on";

    public static void MapAiTryOnV1(this WebApplication app)
    {
        app.MapPost("/api/v1/recommendations/try-on", TryOnSaree)
            .DisableAntiforgery()
            .WithTags(Tag);
    }

    private static async Task<IResult> TryOnSaree(
        HttpRequest request,
        IConfiguration config,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IMediaStorage storage,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var apiKey = (config["AI:GeminiApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY") ?? "").Trim();
        if (string.IsNullOrWhiteSpace(apiKey))
            return Results.BadRequest(new { error = "GEMINI_API_KEY is not configured on Commerce.Api." });

        if (!request.HasFormContentType)
            return Results.BadRequest(new { error = "multipart/form-data required." });

        var form = await request.ReadFormAsync(ct);
        var productId = form["productId"].ToString().Trim();
        var requestedStorageKey = form["storageKey"].ToString().Trim();
        var selfieFile = form.Files.GetFile("selfie");
        if (string.IsNullOrWhiteSpace(productId) || selfieFile is null || selfieFile.Length == 0)
            return Results.BadRequest(new { error = "productId and selfie image are required." });

        if (selfieFile.Length > 10 * 1024 * 1024)
            return Results.BadRequest(new { error = "Selfie image must be under 10 MB." });

        var product = await db.Products.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == productId && p.TenantId == tenantId, ct);
        if (product is null)
            return Results.NotFound(new { error = "Product not found." });

        var targetStorageKey = product.HeroStorageKey;
        if (!string.IsNullOrWhiteSpace(requestedStorageKey))
        {
            var isKnownMedia = string.Equals(requestedStorageKey, product.HeroStorageKey, StringComparison.OrdinalIgnoreCase)
                || await db.ProductMedia.AsNoTracking()
                    .Join(db.MediaAssets.AsNoTracking(), pm => pm.MediaAssetId, ma => ma.Id, (pm, ma) => new { pm.ProductId, ma.StorageKey })
                    .AnyAsync(x => x.ProductId == productId && x.StorageKey == requestedStorageKey, ct);
            if (isKnownMedia)
                targetStorageKey = requestedStorageKey;
        }

        if (string.IsNullOrWhiteSpace(targetStorageKey))
            return Results.BadRequest(new { error = "Selected saree has no primary image." });

        byte[] sareeBytes;
        try
        {
            await using var sStream = await storage.OpenReadAsync(targetStorageKey, ct);
            if (sStream is null)
                return Results.BadRequest(new { error = "Saree image file not found in storage." });
            using var sMs = new MemoryStream();
            await sStream.CopyToAsync(sMs, ct);
            sareeBytes = sMs.ToArray();
        }
        catch
        {
            return Results.BadRequest(new { error = "Could not read saree image from storage." });
        }

        byte[] selfieBytes;
        using (var uMs = new MemoryStream((int)selfieFile.Length))
        {
            await selfieFile.CopyToAsync(uMs, ct);
            selfieBytes = uMs.ToArray();
        }

        var selfieMime = string.IsNullOrWhiteSpace(selfieFile.ContentType) ? "image/jpeg" : selfieFile.ContentType;
        var sareeMime = targetStorageKey.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png"
            : targetStorageKey.EndsWith(".webp", StringComparison.OrdinalIgnoreCase) ? "image/webp"
            : "image/jpeg";

        var prompt =
            $"TASK: Virtual Saree Try-On (Outfit Replacement). " +
            $"Completely replace the clothing worn by the person in Image 1 with a full traditional Indian Nivi-draped saree made from the exact saree shown in Image 2 ({product.TitleDisplay}). " +
            "You MUST change her outfit: remove her current dress/top/bottoms and dress her in the saree from Image 2, including a matching blouse, neat waist-to-ankle front pleats, and the decorative pallu draped over her left shoulder. " +
            "Match the exact saree color, fabric texture, border pattern, motifs, and pallu design from Image 2. " +
            "Keep only her face, hair, skin tone, pose, and background from Image 1. Output a single photorealistic full-length image.";

        var models = new[]
        {
            "gemini-3.1-flash-image",
            "gemini-2.5-flash-image",
            "gemini-3.1-flash-lite-image",
            "gemini-3-pro-image"
        };
        string? lastError = null;
        var saw429 = false;

        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
        foreach (var model in models)
        {
            var payload = new JsonObject
            {
                ["contents"] = new JsonArray
                {
                    new JsonObject
                    {
                        ["parts"] = new JsonArray
                        {
                            new JsonObject { ["text"] = prompt },
                            new JsonObject { ["text"] = "Image 1 (Person whose outfit must be replaced):" },
                            new JsonObject
                            {
                                ["inlineData"] = new JsonObject
                                {
                                    ["mimeType"] = selfieMime,
                                    ["data"] = Convert.ToBase64String(selfieBytes)
                                }
                            },
                            new JsonObject { ["text"] = "Image 2 (Target saree to drape onto the person):" },
                            new JsonObject
                            {
                                ["inlineData"] = new JsonObject
                                {
                                    ["mimeType"] = sareeMime,
                                    ["data"] = Convert.ToBase64String(sareeBytes)
                                }
                            }
                        }
                    }
                },
                ["generationConfig"] = new JsonObject
                {
                    ["responseModalities"] = new JsonArray("IMAGE")
                }
            };

            var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={Uri.EscapeDataString(apiKey)}";
            try
            {
                using var res = await client.PostAsync(
                    url,
                    new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"),
                    ct);
                var bodyText = await res.Content.ReadAsStringAsync(ct);
                if (!res.IsSuccessStatusCode)
                {
                    if ((int)res.StatusCode == 429) saw429 = true;
                    lastError = $"Gemini ({model}) returned {(int)res.StatusCode}: {bodyText[..Math.Min(300, bodyText.Length)]}";
                    continue;
                }

                using var doc = JsonDocument.Parse(bodyText);
                if (doc.RootElement.TryGetProperty("candidates", out var candidates) && candidates.GetArrayLength() > 0)
                {
                    var parts = candidates[0].GetProperty("content").GetProperty("parts");
                    foreach (var part in parts.EnumerateArray())
                    {
                        if (part.TryGetProperty("inlineData", out var inlineData))
                        {
                            var mime = inlineData.TryGetProperty("mimeType", out var mEl) ? mEl.GetString() ?? "image/png" : "image/png";
                            var b64 = inlineData.TryGetProperty("data", out var dEl) ? dEl.GetString() : null;
                            if (!string.IsNullOrWhiteSpace(b64))
                            {
                                return Results.Ok(new
                                {
                                    model,
                                    imageDataUrl = $"data:{mime};base64,{b64}"
                                });
                            }
                        }
                    }
                }
                lastError = $"Gemini ({model}) did not return an image.";
            }
            catch (Exception ex)
            {
                lastError = ex.Message;
            }
        }

        if (saw429)
        {
            return Results.Json(new
            {
                error = "Gemini image generation quota exceeded (429 Too Many Requests). On Google AI Studio's free tier, image-generation models have 0/restricted quota — enable billing on your Gemini API project in Google AI Studio (aistudio.google.com) to use AI Selfie Mirror."
            }, statusCode: 429);
        }

        return Results.Json(new { error = lastError ?? "AI try-on image generation failed." }, statusCode: 502);
    }
}
