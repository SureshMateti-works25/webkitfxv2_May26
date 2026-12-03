using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Commerce.Api.Audit;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Commerce.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using WebkitFx.Platform.Media;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class RecommendationEndpoints
{
    private const string AdminPolicy = "Admin";
    private const string Tag = "recommendations";

    public static void MapRecommendationsV1(this WebApplication app)
    {
        app.MapGet("/api/v1/recommendations/config", GetPublicConfig)
            .WithTags(Tag);

        app.MapGet("/api/v1/admin/recommendations/config", GetAdminConfig)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapPut("/api/v1/admin/recommendations/config", PutAdminConfig)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapGet("/api/v1/visitor/preferences", GetVisitorPreferences)
            .RequireAuthorization()
            .WithTags(Tag);

        app.MapPut("/api/v1/visitor/preferences", PutVisitorPreferences)
            .RequireAuthorization()
            .WithTags(Tag);

        app.MapPost("/api/v1/visitor/events", RecordVisitorEvent)
            .WithTags(Tag);

        app.MapGet("/api/v1/recommendations/for-you", GetForYouRecommendations)
            .WithTags(Tag);

        app.MapPost("/api/v1/recommendations/stylist-query", HandleStylistQuery)
            .WithTags(Tag);

        app.MapGet("/api/v1/admin/recommendations/ai-status", GetAiTaggerStatus)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);

        app.MapPost("/api/v1/admin/recommendations/ai-tag-all", AiTagAllProducts)
            .RequireAuthorization(AdminPolicy)
            .WithTags(Tag);
    }

    private static string? ActorId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? user.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub);

    private static string NormalizeAppType(string? raw) =>
        string.IsNullOrWhiteSpace(raw) ? "sarees" : raw.Trim().ToLowerInvariant();

    private static async Task<RecommendationConfig> GetOrSeedConfigAsync(
        CommerceDbContext db,
        string tenantId,
        string appType,
        CancellationToken ct)
    {
        var existing = await db.RecommendationConfigs
            .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.ApplicationType == appType, ct);
        if (existing is not null)
            return existing;

        var (schemaJson, rulesJson) = appType == "sarees"
            ? (DefaultSareesSchemaJson, DefaultSareesRulesJson)
            : (DefaultGenericSchemaJson, DefaultGenericRulesJson);

        var created = new RecommendationConfig
        {
            Id = "rc_" + Guid.NewGuid().ToString("N")[..12],
            TenantId = tenantId,
            ApplicationType = appType,
            SchemaJson = schemaJson,
            RulesJson = rulesJson,
            Enabled = true,
            UpdatedAt = DateTimeOffset.UtcNow
        };
        db.RecommendationConfigs.Add(created);
        await db.SaveChangesAsync(ct);
        return created;
    }

    private static async Task<IResult> GetPublicConfig(
        string? appType,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var normApp = NormalizeAppType(appType);
        var cfg = await GetOrSeedConfigAsync(db, tenantId, normApp, ct);
        return Results.Ok(new
        {
            applicationType = cfg.ApplicationType,
            enabled = cfg.Enabled,
            schema = ParseJsonNodeOrDefault(cfg.SchemaJson, () => new JsonArray()),
            updatedAt = cfg.UpdatedAt
        });
    }

    private static async Task<IResult> GetAdminConfig(
        string? appType,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var normApp = NormalizeAppType(appType);
        var cfg = await GetOrSeedConfigAsync(db, tenantId, normApp, ct);
        return Results.Ok(new
        {
            id = cfg.Id,
            applicationType = cfg.ApplicationType,
            enabled = cfg.Enabled,
            schemaJson = cfg.SchemaJson,
            rulesJson = cfg.RulesJson,
            updatedAt = cfg.UpdatedAt
        });
    }

    public sealed class PutAdminRecommendationConfigRequest
    {
        public string? ApplicationType { get; set; }
        public bool? Enabled { get; set; }
        public string? SchemaJson { get; set; }
        public string? RulesJson { get; set; }
    }

    private static async Task<IResult> PutAdminConfig(
        PutAdminRecommendationConfigRequest body,
        HttpRequest request,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var normApp = NormalizeAppType(body.ApplicationType);
        if (!string.IsNullOrWhiteSpace(body.SchemaJson))
        {
            try { JsonDocument.Parse(body.SchemaJson); }
            catch { return Results.BadRequest(new { error = "invalid_schema_json" }); }
        }
        if (!string.IsNullOrWhiteSpace(body.RulesJson))
        {
            try { JsonDocument.Parse(body.RulesJson); }
            catch { return Results.BadRequest(new { error = "invalid_rules_json" }); }
        }

        var cfg = await db.RecommendationConfigs
            .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.ApplicationType == normApp, ct);
        if (cfg is null)
        {
            cfg = new RecommendationConfig
            {
                Id = "rc_" + Guid.NewGuid().ToString("N")[..12],
                TenantId = tenantId,
                ApplicationType = normApp,
                SchemaJson = body.SchemaJson ?? DefaultGenericSchemaJson,
                RulesJson = body.RulesJson ?? DefaultGenericRulesJson,
                Enabled = body.Enabled ?? true,
                UpdatedAt = DateTimeOffset.UtcNow
            };
            db.RecommendationConfigs.Add(cfg);
        }
        else
        {
            if (body.Enabled.HasValue) cfg.Enabled = body.Enabled.Value;
            if (!string.IsNullOrWhiteSpace(body.SchemaJson)) cfg.SchemaJson = body.SchemaJson;
            if (!string.IsNullOrWhiteSpace(body.RulesJson)) cfg.RulesJson = body.RulesJson;
            cfg.UpdatedAt = DateTimeOffset.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        return Results.Ok(new
        {
            id = cfg.Id,
            applicationType = cfg.ApplicationType,
            enabled = cfg.Enabled,
            schemaJson = cfg.SchemaJson,
            rulesJson = cfg.RulesJson,
            updatedAt = cfg.UpdatedAt
        });
    }

    private static async Task<IResult> GetVisitorPreferences(
        string? appType,
        HttpRequest request,
        ClaimsPrincipal user,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;
        var userId = ActorId(user);
        if (string.IsNullOrWhiteSpace(userId)) return Results.Unauthorized();

        var normApp = NormalizeAppType(appType);
        var row = await db.VisitorPreferences.AsNoTracking()
            .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.PortalUserId == userId && x.ApplicationType == normApp, ct);

        return Results.Ok(new
        {
            applicationType = normApp,
            preferences = ParseJsonNodeOrDefault(row?.PreferencesJson, () => new JsonObject()),
            dislikes = ParseJsonNodeOrDefault(row?.DislikesJson, () => new JsonArray()),
            updatedAt = row?.UpdatedAt
        });
    }

    public sealed class PutVisitorPreferencesRequest
    {
        public string? ApplicationType { get; set; }
        public JsonElement? Preferences { get; set; }
        public JsonElement? Dislikes { get; set; }
    }

    private static async Task<IResult> PutVisitorPreferences(
        PutVisitorPreferencesRequest body,
        HttpRequest request,
        ClaimsPrincipal user,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;
        var userId = ActorId(user);
        if (string.IsNullOrWhiteSpace(userId)) return Results.Unauthorized();

        var normApp = NormalizeAppType(body.ApplicationType);
        var prefsJson = body.Preferences.HasValue ? body.Preferences.Value.GetRawText() : "{}";
        var dislikesJson = body.Dislikes.HasValue ? body.Dislikes.Value.GetRawText() : "[]";

        var row = await db.VisitorPreferences
            .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.PortalUserId == userId && x.ApplicationType == normApp, ct);
        if (row is null)
        {
            row = new VisitorPreference
            {
                Id = "vp_" + Guid.NewGuid().ToString("N")[..12],
                TenantId = tenantId,
                PortalUserId = userId,
                ApplicationType = normApp,
                PreferencesJson = prefsJson,
                DislikesJson = dislikesJson,
                UpdatedAt = DateTimeOffset.UtcNow
            };
            db.VisitorPreferences.Add(row);
        }
        else
        {
            row.PreferencesJson = prefsJson;
            row.DislikesJson = dislikesJson;
            row.UpdatedAt = DateTimeOffset.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        return Results.Ok(new
        {
            applicationType = row.ApplicationType,
            preferences = ParseJsonNodeOrDefault(row.PreferencesJson, () => new JsonObject()),
            dislikes = ParseJsonNodeOrDefault(row.DislikesJson, () => new JsonArray()),
            updatedAt = row.UpdatedAt
        });
    }

    public sealed class RecordVisitorEventRequest
    {
        public string? ApplicationType { get; set; }
        public string? ProductId { get; set; }
        public string? EventType { get; set; }
        public string? VisitorKey { get; set; }
        public string? Region { get; set; }
    }

    private static async Task<IResult> RecordVisitorEvent(
        RecordVisitorEventRequest body,
        HttpRequest request,
        ClaimsPrincipal user,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var productId = body.ProductId?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(productId))
            return Results.BadRequest(new { error = "product_id_required" });

        var eventType = (body.EventType ?? "view").Trim().ToLowerInvariant();
        var weight = eventType switch
        {
            "purchase" => 10,
            "cart" => 6,
            "like" => 4,
            "dislike" => -8,
            _ => 1
        };

        var userId = ActorId(user);
        var normApp = NormalizeAppType(body.ApplicationType);

        db.VisitorActivityEvents.Add(new VisitorActivityEvent
        {
            Id = "ve_" + Guid.NewGuid().ToString("N")[..12],
            TenantId = tenantId,
            PortalUserId = string.IsNullOrWhiteSpace(userId) ? null : userId,
            VisitorKey = string.IsNullOrWhiteSpace(body.VisitorKey) ? null : body.VisitorKey.Trim(),
            ApplicationType = normApp,
            ProductId = productId,
            EventType = eventType,
            Region = string.IsNullOrWhiteSpace(body.Region) ? null : body.Region.Trim(),
            Weight = weight,
            CreatedAt = DateTimeOffset.UtcNow
        });

        // If authenticated user clicked dislike, also persist in DislikesJson
        if (eventType == "dislike" && !string.IsNullOrWhiteSpace(userId))
        {
            var pref = await db.VisitorPreferences
                .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.PortalUserId == userId && x.ApplicationType == normApp, ct);
            if (pref is null)
            {
                pref = new VisitorPreference
                {
                    Id = "vp_" + Guid.NewGuid().ToString("N")[..12],
                    TenantId = tenantId,
                    PortalUserId = userId,
                    ApplicationType = normApp,
                    PreferencesJson = "{}",
                    DislikesJson = JsonSerializer.Serialize(new[] { productId }),
                    UpdatedAt = DateTimeOffset.UtcNow
                };
                db.VisitorPreferences.Add(pref);
            }
            else
            {
                var arr = ParseStringArray(pref.DislikesJson);
                if (!arr.Contains(productId, StringComparer.OrdinalIgnoreCase))
                {
                    arr.Add(productId);
                    pref.DislikesJson = JsonSerializer.Serialize(arr);
                    pref.UpdatedAt = DateTimeOffset.UtcNow;
                }
            }
        }

        await db.SaveChangesAsync(ct);
        return Results.Ok(new { recorded = true, eventType, weight });
    }

    private static async Task<IResult> GetForYouRecommendations(
        string? appType,
        string? visitorKey,
        string? region,
        int? limit,
        HttpRequest request,
        ClaimsPrincipal user,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var normApp = NormalizeAppType(appType);
        var take = Math.Clamp(limit ?? 12, 1, 40);
        var cfg = await GetOrSeedConfigAsync(db, tenantId, normApp, ct);
        if (!cfg.Enabled)
            return Results.Ok(new { enabled = false, items = Array.Empty<object>(), activeOccasions = Array.Empty<string>(), hasPreferences = false });

        var userId = ActorId(user);
        VisitorPreference? prefRow = null;
        if (!string.IsNullOrWhiteSpace(userId))
        {
            prefRow = await db.VisitorPreferences.AsNoTracking()
                .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.PortalUserId == userId && x.ApplicationType == normApp, ct);
        }

        var prefs = ParseStringMap(prefRow?.PreferencesJson);
        var dislikes = new HashSet<string>(ParseStringArray(prefRow?.DislikesJson), StringComparer.OrdinalIgnoreCase);
        var hasPreferences = prefs.Count > 0;
        var effectiveRegion = GetPrefFirst(prefs, "region") ?? region?.Trim() ?? "";
        var effectiveReligion = GetPrefFirst(prefs, "religion") ?? "";

        // Load recent activity (30 days) for trending + user history
        var since = DateTimeOffset.UtcNow.AddDays(-30);
        var events = await db.VisitorActivityEvents.AsNoTracking()
            .Where(e => e.TenantId == tenantId && e.ApplicationType == normApp && e.CreatedAt >= since)
            .OrderByDescending(e => e.CreatedAt)
            .Take(1000)
            .ToListAsync(ct);

        var trendingScores = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var regionalTrendingScores = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var userLikedProductIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var userViewedProductIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var ev in events)
        {
            trendingScores[ev.ProductId] = trendingScores.GetValueOrDefault(ev.ProductId) + Math.Max(1, ev.Weight);
            if (!string.IsNullOrWhiteSpace(effectiveRegion)
                && string.Equals(ev.Region, effectiveRegion, StringComparison.OrdinalIgnoreCase))
            {
                regionalTrendingScores[ev.ProductId] = regionalTrendingScores.GetValueOrDefault(ev.ProductId) + Math.Max(1, ev.Weight);
            }

            var isCurrentVisitor = (!string.IsNullOrWhiteSpace(userId) && ev.PortalUserId == userId)
                || (!string.IsNullOrWhiteSpace(visitorKey) && ev.VisitorKey == visitorKey);
            if (isCurrentVisitor)
            {
                if (ev.EventType == "dislike")
                    dislikes.Add(ev.ProductId);
                else if (ev.Weight >= 4)
                    userLikedProductIds.Add(ev.ProductId);
                else
                    userViewedProductIds.Add(ev.ProductId);
            }
        }

        // Load active products + categories
        var products = await db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Status == "active")
            .OrderByDescending(p => p.PublishedAt)
            .Take(300)
            .ToListAsync(ct);

        var productCategories = await db.ProductCategories.AsNoTracking()
            .Where(pc => products.Select(p => p.Id).Contains(pc.ProductId))
            .Join(db.LookupValues.AsNoTracking(), pc => pc.CategoryId, lv => lv.Id, (pc, lv) => new { pc.ProductId, lv.Label })
            .ToListAsync(ct);

        var catsByProduct = productCategories
            .GroupBy(x => x.ProductId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Label).ToList(), StringComparer.OrdinalIgnoreCase);

        // Determine affinity categories & average price from liked/viewed products
        var affinityCategories = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var affinityPrices = new List<long>();
        foreach (var p in products)
        {
            if (userLikedProductIds.Contains(p.Id) || userViewedProductIds.Contains(p.Id))
            {
                if (catsByProduct.TryGetValue(p.Id, out var cList))
                {
                    foreach (var c in cList) affinityCategories.Add(c);
                }
                if (p.MinPriceMinor.HasValue && p.MinPriceMinor.Value > 0)
                    affinityPrices.Add(p.MinPriceMinor.Value);
            }
        }
        var avgAffinityPrice = affinityPrices.Count > 0 ? affinityPrices.Average() : (double?)null;

        // Parse rules JSON
        using var rulesDoc = JsonDocument.Parse(string.IsNullOrWhiteSpace(cfg.RulesJson) ? "{}" : cfg.RulesJson);
        var rulesRoot = rulesDoc.RootElement;

        var activeOccasions = ResolveActiveOccasions(rulesRoot, effectiveReligion, effectiveRegion, DateTime.UtcNow);
        var skinColors = ResolveRuleKeywords(rulesRoot, "skinToneColors", GetPrefFirst(prefs, "skinTone"));
        var bodyKeywords = ResolveRuleKeywords(rulesRoot, "bodyTypeStyles", GetPrefFirst(prefs, "bodyType"));
        var regionKeywords = ResolveRuleKeywords(rulesRoot, "regionStyles", effectiveRegion);
        var preferredColors = GetPrefList(prefs, "preferredColors");
        var favoriteWeaves = GetPrefList(prefs, "favoriteWeaves");
        var dislikedKeywords = GetPrefList(prefs, "dislikedColors")
            .Concat(GetPrefList(prefs, "dislikedFabrics"))
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .ToList();
        var budgetTier = GetPrefFirst(prefs, "budgetTier");

        var scored = new List<(Product Product, double Score, List<string> Reasons)>();

        foreach (var p in products)
        {
            if (dislikes.Contains(p.Id))
                continue;

            var catNames = catsByProduct.TryGetValue(p.Id, out var cs) ? cs : [];
            var haystack = $"{p.TitleDisplay} {p.SearchText} {string.Join(' ', catNames)} {p.CommerceJson}".ToLowerInvariant();

            if (dislikedKeywords.Any(bad => haystack.Contains(bad.ToLowerInvariant())))
                continue;

            double score = 1.0;
            var reasons = new List<string>();

            // 1. Skin tone color match
            if (skinColors.Any(c => haystack.Contains(c)))
            {
                score += 30;
                reasons.Add("Flatters your skin tone");
            }

            // 2. Preferred colors & favorite weaves
            if (preferredColors.Any(c => haystack.Contains(c.ToLowerInvariant())))
            {
                score += 22;
                reasons.Add("Matches your color taste");
            }
            if (favoriteWeaves.Any(w => haystack.Contains(w.ToLowerInvariant())))
            {
                score += 24;
                reasons.Add("Your preferred weave");
            }

            // 3. Body type / drape match
            if (bodyKeywords.Any(b => haystack.Contains(b)))
            {
                score += 15;
                reasons.Add("Suits your drape style");
            }

            // 4. Upcoming festivity / religion match
            foreach (var occ in activeOccasions)
            {
                if (occ.Keywords.Any(k => haystack.Contains(k)))
                {
                    score += 26;
                    reasons.Add($"Great for {occ.Name}");
                    break;
                }
            }

            // 5. Regional weave / trending
            if (regionKeywords.Any(r => haystack.Contains(r)))
            {
                score += 16;
                reasons.Add($"Popular in {effectiveRegion}");
            }
            if (regionalTrendingScores.TryGetValue(p.Id, out var rTrend) && rTrend > 0)
            {
                score += Math.Min(20, rTrend * 2);
                if (!reasons.Any(x => x.Contains(effectiveRegion, StringComparison.OrdinalIgnoreCase)))
                    reasons.Add($"Trending in {effectiveRegion}");
            }
            else if (trendingScores.TryGetValue(p.Id, out var gTrend) && gTrend > 0)
            {
                score += Math.Min(12, gTrend);
            }

            // 6. Visited / liked category & price similarity
            if (catNames.Any(c => affinityCategories.Contains(c)))
            {
                score += 18;
                reasons.Add("Based on your recent views");
            }
            if (avgAffinityPrice.HasValue && p.MinPriceMinor.HasValue && p.MinPriceMinor.Value > 0)
            {
                var diffRatio = Math.Abs(p.MinPriceMinor.Value - avgAffinityPrice.Value) / avgAffinityPrice.Value;
                if (diffRatio <= 0.35)
                    score += 10;
            }

            // 7. Budget tier alignment
            if (!string.IsNullOrWhiteSpace(budgetTier) && p.MinPriceMinor.HasValue)
            {
                var inr = p.MinPriceMinor.Value / 100.0;
                var matchBudget = budgetTier switch
                {
                    "under_2000" => inr <= 2000,
                    "2000_5000" => inr >= 1800 && inr <= 5500,
                    "5000_12000" => inr >= 4500 && inr <= 13000,
                    "luxury_12000_plus" => inr >= 10000,
                    _ => false
                };
                if (matchBudget) score += 12;
            }

            if (reasons.Count == 0)
                reasons.Add("Curated new arrival");

            scored.Add((p, score, reasons.Distinct().Take(3).ToList()));
        }

        var top = scored
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Product.PublishedAt)
            .Take(take)
            .Select(x => new
            {
                productId = x.Product.Id,
                slug = x.Product.Slug,
                title = x.Product.TitleDisplay,
                minPriceMinor = x.Product.MinPriceMinor,
                currency = x.Product.Currency ?? "INR",
                primaryImageUrl = string.IsNullOrWhiteSpace(x.Product.HeroStorageKey)
                    ? null
                    : $"/media/{x.Product.HeroStorageKey.TrimStart('/')}",
                score = Math.Round(x.Score, 1),
                reasons = x.Reasons
            })
            .ToList();

        return Results.Ok(new
        {
            enabled = true,
            applicationType = normApp,
            hasPreferences,
            activeOccasions = activeOccasions.Select(o => o.Name).ToList(),
            items = top
        });
    }

    public sealed class StylistQueryRequest
    {
        public string? ApplicationType { get; set; }
        public string? Query { get; set; }
        public int? Limit { get; set; }
    }

    private static readonly HashSet<string> StylistStopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "show", "me", "find", "a", "an", "the", "for", "with", "and", "or", "in", "on", "to", "of",
        "under", "below", "less", "than", "above", "over", "between", "rs", "inr", "rupees", "price",
        "saree", "sarees", "please", "want", "need", "looking", "good", "best", "nice", "wear"
    };

    private static async Task<IResult> HandleStylistQuery(
        StylistQueryRequest body,
        HttpRequest request,
        ClaimsPrincipal user,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var rawQuery = (body.Query ?? "").Trim();
        if (string.IsNullOrWhiteSpace(rawQuery))
            return Results.BadRequest(new { error = "query_required" });

        var normApp = NormalizeAppType(body.ApplicationType);
        var take = Math.Clamp(body.Limit ?? 12, 1, 30);
        var cfg = await GetOrSeedConfigAsync(db, tenantId, normApp, ct);

        long? minPriceMinor = null;
        long? maxPriceMinor = null;

        var betweenMatch = Regex.Match(rawQuery, @"(?:between|from)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*)\s*(?:and|to|-)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*)", RegexOptions.IgnoreCase);
        if (betweenMatch.Success)
        {
            if (long.TryParse(betweenMatch.Groups[1].Value.Replace(",", ""), out var lo)) minPriceMinor = lo * 100;
            if (long.TryParse(betweenMatch.Groups[2].Value.Replace(",", ""), out var hi)) maxPriceMinor = hi * 100;
        }
        else
        {
            var underMatch = Regex.Match(rawQuery, @"(?:under|below|upto|up to|max|less than)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*)", RegexOptions.IgnoreCase);
            if (underMatch.Success && long.TryParse(underMatch.Groups[1].Value.Replace(",", ""), out var hi))
                maxPriceMinor = hi * 100;

            var aboveMatch = Regex.Match(rawQuery, @"(?:above|over|min|more than)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*)", RegexOptions.IgnoreCase);
            if (aboveMatch.Success && long.TryParse(aboveMatch.Groups[1].Value.Replace(",", ""), out var lo))
                minPriceMinor = lo * 100;
        }

        var tokens = Regex.Matches(rawQuery.ToLowerInvariant(), @"[a-z]{3,}")
            .Select(m => m.Value)
            .Where(t => !StylistStopWords.Contains(t))
            .Distinct()
            .ToList();

        var userId = ActorId(user);
        VisitorPreference? prefRow = null;
        if (!string.IsNullOrWhiteSpace(userId))
        {
            prefRow = await db.VisitorPreferences.AsNoTracking()
                .FirstOrDefaultAsync(x => x.TenantId == tenantId && x.PortalUserId == userId && x.ApplicationType == normApp, ct);
        }

        var prefs = ParseStringMap(prefRow?.PreferencesJson);
        var dislikes = new HashSet<string>(ParseStringArray(prefRow?.DislikesJson), StringComparer.OrdinalIgnoreCase);
        var dislikedKeywords = GetPrefList(prefs, "dislikedColors")
            .Concat(GetPrefList(prefs, "dislikedFabrics"))
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .ToList();

        using var rulesDoc = JsonDocument.Parse(string.IsNullOrWhiteSpace(cfg.RulesJson) ? "{}" : cfg.RulesJson);
        var skinColors = ResolveRuleKeywords(rulesDoc.RootElement, "skinToneColors", GetPrefFirst(prefs, "skinTone"));

        var products = await db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Status == "active")
            .OrderByDescending(p => p.PublishedAt)
            .Take(300)
            .ToListAsync(ct);

        var productCategories = await db.ProductCategories.AsNoTracking()
            .Where(pc => products.Select(p => p.Id).Contains(pc.ProductId))
            .Join(db.LookupValues.AsNoTracking(), pc => pc.CategoryId, lv => lv.Id, (pc, lv) => new { pc.ProductId, lv.Label })
            .ToListAsync(ct);

        var catsByProduct = productCategories
            .GroupBy(x => x.ProductId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Label).ToList(), StringComparer.OrdinalIgnoreCase);

        var scored = new List<(Product Product, double Score, List<string> Reasons)>();
        foreach (var p in products)
        {
            if (dislikes.Contains(p.Id)) continue;
            if (maxPriceMinor.HasValue && p.MinPriceMinor.HasValue && p.MinPriceMinor.Value > maxPriceMinor.Value) continue;
            if (minPriceMinor.HasValue && p.MinPriceMinor.HasValue && p.MinPriceMinor.Value < minPriceMinor.Value) continue;

            var catNames = catsByProduct.TryGetValue(p.Id, out var cs) ? cs : [];
            var haystack = $"{p.TitleDisplay} {p.SearchText} {string.Join(' ', catNames)} {p.CommerceJson}".ToLowerInvariant();
            if (dislikedKeywords.Any(bad => haystack.Contains(bad.ToLowerInvariant()))) continue;

            double score = 0;
            var matchedTokens = new List<string>();
            foreach (var tok in tokens)
            {
                if (haystack.Contains(tok))
                {
                    score += 25;
                    matchedTokens.Add(tok);
                }
            }

            if (tokens.Count > 0 && matchedTokens.Count == 0)
                continue;

            var reasons = new List<string>();
            if (matchedTokens.Count > 0)
                reasons.Add($"Matches: {string.Join(", ", matchedTokens.Take(3))}");
            if (maxPriceMinor.HasValue && p.MinPriceMinor.HasValue)
                reasons.Add($"Within ₹{maxPriceMinor.Value / 100:N0}");
            if (skinColors.Any(c => haystack.Contains(c)))
            {
                score += 15;
                reasons.Add("Flatters your skin tone");
            }

            scored.Add((p, score + 1, reasons.Distinct().Take(3).ToList()));
        }

        var items = scored
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Product.PublishedAt)
            .Take(take)
            .Select(x => new
            {
                productId = x.Product.Id,
                slug = x.Product.Slug,
                title = x.Product.TitleDisplay,
                minPriceMinor = x.Product.MinPriceMinor,
                currency = x.Product.Currency ?? "INR",
                primaryImageUrl = string.IsNullOrWhiteSpace(x.Product.HeroStorageKey)
                    ? null
                    : $"/media/{x.Product.HeroStorageKey.TrimStart('/')}",
                score = Math.Round(x.Score, 1),
                reasons = x.Reasons
            })
            .ToList();

        var summaryParts = new List<string>();
        if (tokens.Count > 0) summaryParts.Add($"style/keywords: {string.Join(", ", tokens)}");
        if (minPriceMinor.HasValue) summaryParts.Add($"min ₹{minPriceMinor.Value / 100:N0}");
        if (maxPriceMinor.HasValue) summaryParts.Add($"under ₹{maxPriceMinor.Value / 100:N0}");

        return Results.Ok(new
        {
            query = rawQuery,
            summary = summaryParts.Count > 0 ? $"Showing matches for {string.Join(" · ", summaryParts)}" : "Showing curated matches",
            items
        });
    }

    private static async Task<IResult> GetAiTaggerStatus(
        HttpRequest request,
        IConfiguration config,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(request.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null) return tenantFail;
        var tenantId = request.ResolveTenantId(tenantContext)!;

        var activeProducts = await db.Products.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Status == "active")
            .Select(p => p.CommerceJson)
            .ToListAsync(ct);

        var taggedCount = activeProducts.Count(j => !string.IsNullOrWhiteSpace(j) && j.Contains("\"aiTags\"", StringComparison.Ordinal));
        return Results.Ok(new
        {
            provider = AiVisionTagger.GetProviderName(config),
            totalActive = activeProducts.Count,
            taggedCount
        });
    }

    private static async Task<IResult> AiTagAllProducts(
        bool? force,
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

        var products = await db.Products
            .Where(p => p.TenantId == tenantId && p.Status == "active")
            .OrderByDescending(p => p.PublishedAt)
            .Take(100)
            .ToListAsync(ct);

        var retagAll = force == true;
        var taggedNow = 0;
        var provider = AiVisionTagger.GetProviderName(config);

        foreach (var p in products)
        {
            if (!retagAll && !string.IsNullOrWhiteSpace(p.CommerceJson) && p.CommerceJson.Contains("\"aiTags\"", StringComparison.Ordinal))
                continue;

            byte[]? imageBytes = null;
            string? mimeType = null;
            if (!string.IsNullOrWhiteSpace(p.HeroStorageKey) && provider != "heuristic")
            {
                try
                {
                    await using var stream = await storage.OpenReadAsync(p.HeroStorageKey, ct);
                    if (stream is not null)
                    {
                        using var ms = new MemoryStream();
                        await stream.CopyToAsync(ms, ct);
                        imageBytes = ms.ToArray();
                        mimeType = p.HeroStorageKey.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png"
                            : p.HeroStorageKey.EndsWith(".webp", StringComparison.OrdinalIgnoreCase) ? "image/webp"
                            : "image/jpeg";
                    }
                }
                catch
                {
                    // Continue with text-only tagging if media stream unavailable
                }
            }

            await AiVisionTagger.EnrichProductAsync(p, imageBytes, mimeType, config, ct);
            taggedNow++;
        }

        if (taggedNow > 0)
            await db.SaveChangesAsync(ct);

        return Results.Ok(new
        {
            provider,
            processed = taggedNow,
            totalChecked = products.Count
        });
    }

    private static JsonNode ParseJsonNodeOrDefault(string? json, Func<JsonNode> fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback();
        try { return JsonNode.Parse(json) ?? fallback(); }
        catch { return fallback(); }
    }

    private static List<string> ParseStringArray(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return JsonSerializer.Deserialize<List<string>>(json) ?? []; }
        catch { return []; }
    }

    private static Dictionary<string, JsonElement> ParseStringMap(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(json) ?? []; }
        catch { return []; }
    }

    private static string? GetPrefFirst(Dictionary<string, JsonElement> prefs, string key)
    {
        if (!prefs.TryGetValue(key, out var el)) return null;
        if (el.ValueKind == JsonValueKind.String) return el.GetString()?.Trim();
        if (el.ValueKind == JsonValueKind.Array)
            return el.EnumerateArray().FirstOrDefault(x => x.ValueKind == JsonValueKind.String).GetString()?.Trim();
        return null;
    }

    private static List<string> GetPrefList(Dictionary<string, JsonElement> prefs, string key)
    {
        if (!prefs.TryGetValue(key, out var el)) return [];
        if (el.ValueKind == JsonValueKind.Array)
            return el.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!.Trim()).Where(s => s.Length > 0).ToList();
        if (el.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(el.GetString()))
            return [el.GetString()!.Trim()];
        return [];
    }

    private static List<string> ResolveRuleKeywords(JsonElement rulesRoot, string section, string? key)
    {
        if (string.IsNullOrWhiteSpace(key)) return [];
        if (!rulesRoot.TryGetProperty(section, out var sec) || sec.ValueKind != JsonValueKind.Object)
            return [];
        foreach (var prop in sec.EnumerateObject())
        {
            if (string.Equals(prop.Name, key, StringComparison.OrdinalIgnoreCase) && prop.Value.ValueKind == JsonValueKind.Array)
            {
                return prop.Value.EnumerateArray()
                    .Where(x => x.ValueKind == JsonValueKind.String)
                    .Select(x => x.GetString()!.Trim().ToLowerInvariant())
                    .Where(s => s.Length > 0)
                    .ToList();
            }
        }
        return [];
    }

    private sealed record ActiveOccasion(string Name, List<string> Keywords);

    private static List<ActiveOccasion> ResolveActiveOccasions(
        JsonElement rulesRoot,
        string religion,
        string region,
        DateTime nowUtc)
    {
        var list = new List<ActiveOccasion>();
        if (!rulesRoot.TryGetProperty("occasionCalendar", out var cal) || cal.ValueKind != JsonValueKind.Array)
            return list;

        var month = nowUtc.Month;
        var nextMonth = nowUtc.AddDays(40).Month;

        foreach (var item in cal.EnumerateArray())
        {
            var name = item.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
            if (string.IsNullOrWhiteSpace(name)) continue;

            var itemReligion = item.TryGetProperty("religion", out var rEl) ? rEl.GetString() ?? "all" : "all";
            var itemRegion = item.TryGetProperty("region", out var regEl) ? regEl.GetString() ?? "all" : "all";
            var months = item.TryGetProperty("months", out var mEl) && mEl.ValueKind == JsonValueKind.Array
                ? mEl.EnumerateArray().Where(x => x.TryGetInt32(out _)).Select(x => x.GetInt32()).ToList()
                : new List<int>();

            var monthMatch = months.Count == 0 || months.Contains(month) || months.Contains(nextMonth);
            var religionMatch = string.Equals(itemReligion, "all", StringComparison.OrdinalIgnoreCase)
                || string.IsNullOrWhiteSpace(religion)
                || string.Equals(itemReligion, religion, StringComparison.OrdinalIgnoreCase);
            var regionMatch = string.Equals(itemRegion, "all", StringComparison.OrdinalIgnoreCase)
                || string.IsNullOrWhiteSpace(region)
                || string.Equals(itemRegion, region, StringComparison.OrdinalIgnoreCase);

            if (monthMatch && religionMatch && regionMatch)
            {
                var kws = item.TryGetProperty("keywords", out var kEl) && kEl.ValueKind == JsonValueKind.Array
                    ? kEl.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!.Trim().ToLowerInvariant()).ToList()
                    : new List<string>();
                list.Add(new ActiveOccasion(name, kws));
            }
        }
        return list;
    }

    private const string DefaultSareesSchemaJson = """
    [
      {
        "key": "skinTone",
        "label": "Skin Tone / Complexion",
        "type": "select",
        "options": [
          { "value": "fair_cool", "label": "Fair / Cool Undertone" },
          { "value": "wheatish_warm", "label": "Wheatish / Warm Undertone" },
          { "value": "dusky_rich", "label": "Dusky / Rich Undertone" },
          { "value": "olive_neutral", "label": "Olive / Neutral Undertone" }
        ]
      },
      {
        "key": "bodyType",
        "label": "Physique / Drape Preference",
        "type": "select",
        "options": [
          { "value": "petite", "label": "Petite (lightweight & narrow borders)" },
          { "value": "tall_athletic", "label": "Tall / Athletic (rich pallu & bold borders)" },
          { "value": "curvy", "label": "Curvy (flowing georgette / soft silk)" },
          { "value": "classic", "label": "Classic All-rounder" }
        ]
      },
      {
        "key": "region",
        "label": "Region / City",
        "type": "select",
        "options": [
          { "value": "South India", "label": "South India (HYD / BLR / CHN)" },
          { "value": "North India", "label": "North India (DEL / LKO / JPR)" },
          { "value": "West India", "label": "West India (MUM / PUN / AMD)" },
          { "value": "East India", "label": "East India (KOL / BBI)" },
          { "value": "International", "label": "International / NRI" }
        ]
      },
      {
        "key": "religion",
        "label": "Cultural / Festival Calendar",
        "type": "select",
        "options": [
          { "value": "Hindu", "label": "Hindu (Diwali, Ugadi, Pongal, Navratri)" },
          { "value": "Muslim", "label": "Muslim (Eid, Nikah, Festive)" },
          { "value": "Christian", "label": "Christian (Christmas, Easter, Bridal)" },
          { "value": "Sikh", "label": "Sikh (Baisakhi, Gurpurab)" },
          { "value": "All", "label": "All Festivals & Secular" }
        ]
      },
      {
        "key": "favoriteWeaves",
        "label": "Favorite Weaves & Fabrics",
        "type": "multi",
        "options": [
          { "value": "Banarasi", "label": "Banarasi" },
          { "value": "Kanchipuram", "label": "Kanchipuram" },
          { "value": "Katan", "label": "Katan Silk" },
          { "value": "Organza", "label": "Organza" },
          { "value": "Chanderi", "label": "Chanderi" },
          { "value": "Gadwal", "label": "Gadwal" },
          { "value": "Cotton", "label": "Handloom Cotton" },
          { "value": "Kalamkari", "label": "Kalamkari" }
        ]
      },
      {
        "key": "preferredColors",
        "label": "Colors You Love",
        "type": "multi",
        "options": [
          { "value": "Red", "label": "Crimson / Red" },
          { "value": "Maroon", "label": "Maroon / Wine" },
          { "value": "Emerald", "label": "Emerald / Green" },
          { "value": "Royal Blue", "label": "Royal / Peacock Blue" },
          { "value": "Mustard", "label": "Mustard / Haldi Yellow" },
          { "value": "Pastel", "label": "Pastel / Blush Pink" },
          { "value": "Gold", "label": "Gold / Tissue" },
          { "value": "Black", "label": "Midnight / Black" }
        ]
      },
      {
        "key": "dislikedColors",
        "label": "Colors or Styles to Avoid (Dislikes)",
        "type": "multi",
        "options": [
          { "value": "Neon", "label": "Neon / Fluorescent" },
          { "value": "Black", "label": "Black" },
          { "value": "White", "label": "Plain White" },
          { "value": "Orange", "label": "Bright Orange" },
          { "value": "Heavy Zari", "label": "Heavy Zari" }
        ]
      },
      {
        "key": "budgetTier",
        "label": "Typical Budget",
        "type": "select",
        "options": [
          { "value": "under_2000", "label": "Under ₹2,000" },
          { "value": "2000_5000", "label": "₹2,000 – ₹5,000" },
          { "value": "5000_12000", "label": "₹5,000 – ₹12,000" },
          { "value": "luxury_12000_plus", "label": "₹12,000+ Heirloom" }
        ]
      }
    ]
    """;

    private const string DefaultSareesRulesJson = """
    {
      "skinToneColors": {
        "fair_cool": ["pastel", "pink", "lavender", "emerald", "royal", "silver", "blue"],
        "wheatish_warm": ["maroon", "mustard", "emerald", "gold", "wine", "teal", "banarasi"],
        "dusky_rich": ["gold", "coral", "magenta", "peacock", "mustard", "ivory", "red"],
        "olive_neutral": ["rose", "teal", "wine", "sage", "copper", "plum", "katan"]
      },
      "bodyTypeStyles": {
        "petite": ["organza", "soft silk", "floral", "chanderi", "lightweight"],
        "tall_athletic": ["kanchipuram", "temple", "broad border", "banarasi", "paithani"],
        "curvy": ["georgette", "soft silk", "katan", "chiffon", "fluid"],
        "classic": ["silk", "handloom", "tassels", "zari"]
      },
      "regionStyles": {
        "South India": ["kanchipuram", "gadwal", "temple", "silk", "kasavu", "pochampally"],
        "North India": ["banarasi", "katan", "chanderi", "organza", "zari"],
        "West India": ["paithani", "bandhani", "patola", "silk"],
        "East India": ["jamdani", "tant", "tussar", "kantha", "cotton"],
        "International": ["organza", "soft silk", "banarasi", "pastel"]
      },
      "occasionCalendar": [
        { "name": "Pongal / Sankranti", "religion": "Hindu", "region": "South India", "months": [1], "keywords": ["silk", "gold", "temple", "kanchipuram", "gadwal"] },
        { "name": "Wedding & Festive Season", "religion": "all", "region": "all", "months": [11, 12, 1, 2], "keywords": ["banarasi", "katan", "zari", "bridal", "silk", "gold"] },
        { "name": "Ugadi / New Year", "religion": "Hindu", "region": "South India", "months": [3, 4], "keywords": ["yellow", "mustard", "green", "silk", "gadwal"] },
        { "name": "Eid Celebrations", "religion": "Muslim", "region": "all", "months": [3, 4, 6], "keywords": ["pastel", "organza", "embroidered", "floral", "ivory"] },
        { "name": "Christmas & Year-End", "religion": "Christian", "region": "all", "months": [12], "keywords": ["red", "wine", "ivory", "gold", "organza"] },
        { "name": "Diwali & Navratri", "religion": "Hindu", "region": "all", "months": [10, 11], "keywords": ["banarasi", "zari", "maroon", "emerald", "festive"] }
      ]
    }
    """;

    private const string DefaultGenericSchemaJson = """
    [
      {
        "key": "region",
        "label": "Region / City",
        "type": "select",
        "options": [
          { "value": "South India", "label": "South India" },
          { "value": "North India", "label": "North India" },
          { "value": "West India", "label": "West India" },
          { "value": "East India", "label": "East India" }
        ]
      },
      {
        "key": "budgetTier",
        "label": "Typical Budget",
        "type": "select",
        "options": [
          { "value": "under_2000", "label": "Budget Friendly" },
          { "value": "2000_5000", "label": "Mid Range" },
          { "value": "luxury_12000_plus", "label": "Premium" }
        ]
      }
    ]
    """;

    private const string DefaultGenericRulesJson = """
    {
      "skinToneColors": {},
      "bodyTypeStyles": {},
      "regionStyles": {},
      "occasionCalendar": []
    }
    """;
}
