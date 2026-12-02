using System.Text.RegularExpressions;

namespace Commerce.Api.Features;

public sealed record ParsedWhatsAppSaree(
    string Title,
    long? PriceMinor,
    string Description,
    string SkuCode,
    string? CategorySlugHint,
    Dictionary<string, string> TypeAttributes);

public static partial class WhatsAppSareeParser
{
    private static readonly (string Keyword, string Slug)[] CategoryKeywords =
    [
        ("kanjeevaram", "kanjeevaram"),
        ("kanchipuram", "kanjeevaram"),
        ("banarasi", "banarasi"),
        ("banaras", "banarasi"),
        ("paithani", "paithani"),
        ("chanderi", "chanderi"),
        ("maheshwari", "chanderi"),
        ("pochampally", "ikat-patola"),
        ("ikat", "ikat-patola"),
        ("patola", "ikat-patola"),
        ("gadwal", "gadwal-uppada"),
        ("uppada", "gadwal-uppada"),
        ("organza", "organza-tissue"),
        ("tissue", "organza-tissue"),
        ("georgette", "georgette-chiffon"),
        ("chiffon", "georgette-chiffon"),
        ("linen", "linen-cotton"),
        ("cotton", "linen-cotton"),
        ("crepe", "crepe-satin"),
        ("satin", "crepe-satin"),
        ("kalamkari", "kalamkari"),
        ("bandhani", "bandhani"),
        ("leheriya", "bandhani"),
        ("zari", "zari-embroidery"),
        ("embroidery", "zari-embroidery"),
        ("bridal", "bridal-heritage"),
        ("wedding", "bridal-heritage"),
        ("festive", "festive"),
        ("handloom", "handlooms"),
        ("silk", "silk")
    ];

    public static ParsedWhatsAppSaree Parse(string? rawText, string? fallbackTitle = null)
    {
        var text = (rawText ?? string.Empty).Replace("\r\n", "\n").Trim();
        var rawLines = text
            .Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(CleanLine)
            .Where(l => !string.IsNullOrWhiteSpace(l))
            .ToList();

        long? priceMinor = ExtractPriceMinor(text);
        string? explicitSku = ExtractSkuCode(text);

        string title = string.Empty;
        var descriptionLines = new List<string>();
        var attrs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var line in rawLines)
        {
            if (IsPriceLine(line) || IsSizeHeading(line))
            {
                if (IsPriceLine(line)) continue;
                continue;
            }

            if (string.IsNullOrEmpty(title))
            {
                title = line;
                continue;
            }

            descriptionLines.Add(line);

            var lc = line.ToLowerInvariant();
            if (lc.Contains("saree length") || lc.Contains("length with blouse"))
                attrs["sareeLength"] = ExtractAfterSeparator(line);
            else if (lc.Contains("blouse length"))
                attrs["blouseLength"] = ExtractAfterSeparator(line);
            else if (lc.Contains("with blouse") || lc.Contains("blouse piece"))
                attrs["blouse"] = line;
            else if (lc.Contains("border"))
                attrs["border"] = line;
            else if (lc.Contains("pallu"))
                attrs["pallu"] = line;
        }

        if (string.IsNullOrWhiteSpace(title))
            title = string.IsNullOrWhiteSpace(fallbackTitle) ? "Saree Listing" : fallbackTitle.Trim();

        if (title.Length > 240)
            title = title[..240].Trim();

        string? categorySlugHint = null;
        var fullLower = text.ToLowerInvariant();
        foreach (var (kw, slug) in CategoryKeywords)
        {
            if (fullLower.Contains(kw, StringComparison.Ordinal))
            {
                categorySlugHint = slug;
                break;
            }
        }

        if (!attrs.ContainsKey("weave") && categorySlugHint is not null)
            attrs["weave"] = categorySlugHint;

        var skuCode = explicitSku ?? $"WA-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..4].ToUpperInvariant()}";
        var description = string.Join("\n", descriptionLines);

        return new ParsedWhatsAppSaree(title, priceMinor, description, skuCode, categorySlugHint, attrs);
    }

    private static string CleanLine(string raw)
    {
        var s = LeadingDecorRegex().Replace(raw.Trim(), string.Empty).Trim();
        return s;
    }

    private static bool IsPriceLine(string line)
    {
        return PriceLineRegex().IsMatch(line);
    }

    private static bool IsSizeHeading(string line)
    {
        var lc = line.Trim().TrimEnd(':').ToLowerInvariant();
        return lc is "size" or "dimensions" or "details" or "specifications";
    }

    private static string ExtractAfterSeparator(string line)
    {
        var idx = line.IndexOfAny(['-', ':']);
        if (idx >= 0 && idx + 1 < line.Length)
            return line[(idx + 1)..].Trim();
        return line;
    }

    private static long? ExtractPriceMinor(string text)
    {
        var m = PriceValueRegex().Match(text);
        if (!m.Success)
            return null;
        var numStr = m.Groups[1].Value.Replace(",", "", StringComparison.Ordinal);
        if (decimal.TryParse(numStr, out var rupees) && rupees > 0 && rupees < 10_000_000m)
            return (long)Math.Round(rupees * 100m, MidpointRounding.AwayFromZero);
        return null;
    }

    private static string? ExtractSkuCode(string text)
    {
        var m = SkuLabelRegex().Match(text);
        if (m.Success)
        {
            var val = m.Groups[1].Value.Trim();
            if (val.Length is >= 3 and <= 64)
                return val;
        }
        return null;
    }

    [GeneratedRegex(@"^[\s\p{So}\p{Cs}•\-\*✅📌🔹🔸]+")]
    private static partial Regex LeadingDecorRegex();

    [GeneratedRegex(@"(?i)^(?:price|mrp|rate)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*\d")]
    private static partial Regex PriceLineRegex();

    [GeneratedRegex(@"(?i)(?:price\s*[:\-]?\s*)?(?:rs\.?|inr|₹)\s*([0-9][0-9,]{1,7}(?:\.\d{1,2})?)|([0-9][0-9,]{2,7})\s*/-")]
    private static partial Regex PriceValueRegex();

    [GeneratedRegex(@"(?i)(?:code|sku|design\s*(?:no|code)?)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-_]{2,40})")]
    private static partial Regex SkuLabelRegex();
}
