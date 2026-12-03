using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Commerce.Api.Entities;

namespace Commerce.Api.Features;

public sealed record AiProductTags(
    string Provider,
    List<string> Colors,
    List<string> Undertones,
    string? Weave,
    string? BorderStyle,
    List<string> Occasions,
    string? DrapeStyle,
    string? Summary);

public static class AiVisionTagger
{
    private static readonly string[] KnownColors =
    [
        "red", "maroon", "wine", "crimson", "emerald", "green", "teal", "peacock",
        "royal blue", "blue", "navy", "mustard", "yellow", "haldi", "gold", "golden",
        "pastel", "pink", "blush", "lavender", "ivory", "white", "black", "coral",
        "magenta", "purple", "violet", "copper", "silver", "orange", "peach", "beige"
    ];

    private static readonly string[] KnownWeaves =
    [
        "banarasi", "kanchipuram", "katan", "organza", "chanderi", "gadwal",
        "pochampally", "paithani", "jamdani", "tussar", "cotton", "kalamkari",
        "georgette", "chiffon", "silk", "soft silk", "handloom", "linen"
    ];

    private static readonly string[] KnownOccasions =
    [
        "wedding", "bridal", "festive", "diwali", "pongal", "ugadi", "eid",
        "christmas", "navratri", "haldi", "mehendi", "casual", "office", "party"
    ];

    public static string GetProviderName(IConfiguration config)
    {
        if (!string.IsNullOrWhiteSpace(ResolveGeminiKey(config))) return "gemini";
        if (!string.IsNullOrWhiteSpace(ResolveOpenAiKey(config))) return "openai";
        return "heuristic";
    }

    private static string ResolveGeminiKey(IConfiguration config) =>
        (config["AI:GeminiApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY") ?? "").Trim();

    private static string ResolveOpenAiKey(IConfiguration config) =>
        (config["AI:OpenAiApiKey"] ?? Environment.GetEnvironmentVariable("OPENAI_API_KEY") ?? "").Trim();

    public static async Task<AiProductTags> AnalyzeAsync(
        string title,
        string? description,
        byte[]? imageBytes,
        string? mimeType,
        IConfiguration config,
        CancellationToken ct)
    {
        var geminiKey = ResolveGeminiKey(config);
        if (!string.IsNullOrWhiteSpace(geminiKey))
        {
            var res = await TryGeminiAsync(geminiKey, title, description, imageBytes, mimeType, ct);
            if (res is not null) return res;
        }

        var openAiKey = ResolveOpenAiKey(config);
        if (!string.IsNullOrWhiteSpace(openAiKey))
        {
            var res = await TryOpenAiAsync(openAiKey, title, description, imageBytes, mimeType, ct);
            if (res is not null) return res;
        }

        return AnalyzeHeuristic(title, description);
    }

    public static async Task<AiProductTags> EnrichProductAsync(
        Product product,
        byte[]? imageBytes,
        string? mimeType,
        IConfiguration config,
        CancellationToken ct)
    {
        JsonObject commerceObj;
        try
        {
            commerceObj = JsonNode.Parse(string.IsNullOrWhiteSpace(product.CommerceJson) ? "{}" : product.CommerceJson) as JsonObject
                ?? new JsonObject();
        }
        catch
        {
            commerceObj = new JsonObject();
        }

        var description = commerceObj["description"]?.GetValue<string?>();
        var tags = await AnalyzeAsync(product.TitleDisplay, description, imageBytes, mimeType, config, ct);

        commerceObj["aiTags"] = new JsonObject
        {
            ["provider"] = tags.Provider,
            ["colors"] = new JsonArray(tags.Colors.Select(c => JsonValue.Create(c)).ToArray()),
            ["undertones"] = new JsonArray(tags.Undertones.Select(u => JsonValue.Create(u)).ToArray()),
            ["weave"] = tags.Weave,
            ["borderStyle"] = tags.BorderStyle,
            ["occasions"] = new JsonArray(tags.Occasions.Select(o => JsonValue.Create(o)).ToArray()),
            ["drapeStyle"] = tags.DrapeStyle,
            ["summary"] = tags.Summary,
            ["taggedAt"] = DateTimeOffset.UtcNow.ToString("O")
        };

        product.CommerceJson = commerceObj.ToJsonString();

        var extraTokens = new List<string>();
        extraTokens.AddRange(tags.Colors);
        extraTokens.AddRange(tags.Undertones);
        if (!string.IsNullOrWhiteSpace(tags.Weave)) extraTokens.Add(tags.Weave);
        if (!string.IsNullOrWhiteSpace(tags.BorderStyle)) extraTokens.Add(tags.BorderStyle);
        extraTokens.AddRange(tags.Occasions);
        if (!string.IsNullOrWhiteSpace(tags.DrapeStyle)) extraTokens.Add(tags.DrapeStyle);

        var existingSearch = (product.SearchText ?? product.TitleDisplay).ToLowerInvariant();
        var missing = extraTokens
            .Select(t => t.Trim().ToLowerInvariant())
            .Where(t => t.Length > 0 && !existingSearch.Contains(t))
            .Distinct()
            .ToList();

        if (missing.Count > 0)
            product.SearchText = $"{existingSearch} {string.Join(' ', missing)}".Trim();

        return tags;
    }

    private static AiProductTags AnalyzeHeuristic(string title, string? description)
    {
        var text = $"{title} {description}".ToLowerInvariant();
        var colors = KnownColors.Where(c => text.Contains(c)).Distinct().ToList();
        var weave = KnownWeaves.FirstOrDefault(w => text.Contains(w));
        var occasions = KnownOccasions.Where(o => text.Contains(o)).Distinct().ToList();

        if (occasions.Count == 0 && (text.Contains("zari") || text.Contains("banarasi") || text.Contains("kanchipuram") || text.Contains("silk")))
            occasions.AddRange(["wedding", "festive"]);
        if (occasions.Count == 0 && (text.Contains("cotton") || text.Contains("linen")))
            occasions.AddRange(["casual", "office"]);

        var borderStyle = text.Contains("temple") ? "temple border"
            : text.Contains("zari") ? "zari border"
            : text.Contains("contrast") ? "contrast border"
            : text.Contains("floral") ? "floral border"
            : null;

        var drapeStyle = text.Contains("organza") || text.Contains("georgette") || text.Contains("chiffon")
            ? "lightweight"
            : text.Contains("kanchipuram") || text.Contains("banarasi") || text.Contains("zari")
                ? "rich"
                : "classic";

        var undertones = new List<string>();
        if (colors.Any(c => c is "pastel" or "pink" or "lavender" or "silver" or "royal blue"))
            undertones.Add("fair_cool");
        if (colors.Any(c => c is "maroon" or "mustard" or "gold" or "golden" or "emerald" or "wine"))
            undertones.Add("wheatish_warm");
        if (colors.Any(c => c is "gold" or "coral" or "magenta" or "peacock" or "ivory" or "red"))
            undertones.Add("dusky_rich");
        if (colors.Any(c => c is "teal" or "wine" or "copper" or "purple" or "emerald"))
            undertones.Add("olive_neutral");
        if (undertones.Count == 0)
            undertones.AddRange(["wheatish_warm", "olive_neutral"]);

        var summary = string.Join(" · ", new[]
        {
            weave,
            colors.Count > 0 ? string.Join("/", colors.Take(2)) : null,
            occasions.Count > 0 ? occasions[0] : null
        }.Where(s => !string.IsNullOrWhiteSpace(s)));

        return new AiProductTags(
            "heuristic",
            colors,
            undertones.Distinct().ToList(),
            weave,
            borderStyle,
            occasions,
            drapeStyle,
            string.IsNullOrWhiteSpace(summary) ? "curated saree" : summary);
    }

    private const string VisionPrompt = """
        Analyze this Indian saree product (title, description, and image if provided).
        Return ONLY valid JSON with these exact keys:
        {
          "colors": ["list of visible/stated saree colors in lowercase, e.g. maroon, gold, pastel pink"],
          "undertones": ["subset of: fair_cool, wheatish_warm, dusky_rich, olive_neutral"],
          "weave": "primary weave or fabric in lowercase, e.g. banarasi, kanchipuram, organza, katan silk",
          "borderStyle": "border style in lowercase, e.g. temple border, zari border, contrast border",
          "occasions": ["subset of: wedding, bridal, festive, diwali, pongal, ugadi, eid, casual, office, party"],
          "drapeStyle": "one of: lightweight, rich, classic",
          "summary": "short 5-8 word stylist summary"
        }
        """;

    private static async Task<AiProductTags?> TryGeminiAsync(
        string apiKey,
        string title,
        string? description,
        byte[]? imageBytes,
        string? mimeType,
        CancellationToken ct)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
            var parts = new JsonArray
            {
                new JsonObject { ["text"] = $"{VisionPrompt}\n\nTitle: {title}\nDescription: {description ?? ""}" }
            };
            if (imageBytes is { Length: > 0 })
            {
                parts.Add(new JsonObject
                {
                    ["inlineData"] = new JsonObject
                    {
                        ["mimeType"] = string.IsNullOrWhiteSpace(mimeType) ? "image/jpeg" : mimeType,
                        ["data"] = Convert.ToBase64String(imageBytes)
                    }
                });
            }

            var payload = new JsonObject
            {
                ["contents"] = new JsonArray { new JsonObject { ["parts"] = parts } },
                ["generationConfig"] = new JsonObject { ["responseMimeType"] = "application/json" }
            };

            var url = $"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={Uri.EscapeDataString(apiKey)}";
            using var res = await client.PostAsync(url, new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"), ct);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
            var jsonText = doc.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString();
            return ParseAiJson("gemini", jsonText);
        }
        catch
        {
            return null;
        }
    }

    private static async Task<AiProductTags?> TryOpenAiAsync(
        string apiKey,
        string title,
        string? description,
        byte[]? imageBytes,
        string? mimeType,
        CancellationToken ct)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            var contentArr = new JsonArray
            {
                new JsonObject { ["type"] = "text", ["text"] = $"{VisionPrompt}\n\nTitle: {title}\nDescription: {description ?? ""}" }
            };
            if (imageBytes is { Length: > 0 })
            {
                var mt = string.IsNullOrWhiteSpace(mimeType) ? "image/jpeg" : mimeType;
                contentArr.Add(new JsonObject
                {
                    ["type"] = "image_url",
                    ["image_url"] = new JsonObject { ["url"] = $"data:{mt};base64,{Convert.ToBase64String(imageBytes)}" }
                });
            }

            var payload = new JsonObject
            {
                ["model"] = "gpt-4o-mini",
                ["response_format"] = new JsonObject { ["type"] = "json_object" },
                ["messages"] = new JsonArray
                {
                    new JsonObject { ["role"] = "user", ["content"] = contentArr }
                }
            };

            using var res = await client.PostAsync(
                "https://api.openai.com/v1/chat/completions",
                new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"),
                ct);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
            var jsonText = doc.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
                .GetString();
            return ParseAiJson("openai", jsonText);
        }
        catch
        {
            return null;
        }
    }

    private static AiProductTags? ParseAiJson(string provider, string? jsonText)
    {
        if (string.IsNullOrWhiteSpace(jsonText)) return null;
        try
        {
            using var doc = JsonDocument.Parse(jsonText);
            var root = doc.RootElement;
            return new AiProductTags(
                provider,
                ReadArray(root, "colors"),
                ReadArray(root, "undertones"),
                root.TryGetProperty("weave", out var w) && w.ValueKind == JsonValueKind.String ? w.GetString() : null,
                root.TryGetProperty("borderStyle", out var b) && b.ValueKind == JsonValueKind.String ? b.GetString() : null,
                ReadArray(root, "occasions"),
                root.TryGetProperty("drapeStyle", out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null,
                root.TryGetProperty("summary", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null);
        }
        catch
        {
            return null;
        }
    }

    private static List<string> ReadArray(JsonElement root, string prop)
    {
        if (!root.TryGetProperty(prop, out var el) || el.ValueKind != JsonValueKind.Array)
            return [];
        return el.EnumerateArray()
            .Where(x => x.ValueKind == JsonValueKind.String)
            .Select(x => x.GetString()!.Trim().ToLowerInvariant())
            .Where(s => s.Length > 0)
            .Distinct()
            .ToList();
    }
}
