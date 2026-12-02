using System.Text.Json;

namespace Commerce.Api.Catalog;

/// <summary>Reads optional storefront display vendor code from <c>Product.CommerceJson</c>.</summary>
public static class CommerceVendorDisplayReader
{
    /// <summary>
    /// Prefers <c>vendor.vendorCode</c>, then <c>vendor.outletCode</c>, then <c>merchandising.vendorCode</c>.
    /// When JSON has no code, falls back to <paramref name="vendorPortalUserId"/> (portal user id) if set.
    /// </summary>
    /// <summary>Prefers <c>vendor.displayName</c>, then <c>vendor.businessName</c>.</summary>
    public static string? ResolveVendorDisplayName(string? commerceJson)
    {
        if (string.IsNullOrWhiteSpace(commerceJson))
            return null;
        try
        {
            using var doc = JsonDocument.Parse(commerceJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return null;

            if (doc.RootElement.TryGetProperty("vendor", out var v) && v.ValueKind == JsonValueKind.Object)
            {
                var dn = ReadString(v, "displayName");
                if (!string.IsNullOrWhiteSpace(dn))
                    return dn.Trim();
                var biz = ReadString(v, "businessName");
                if (!string.IsNullOrWhiteSpace(biz))
                    return biz.Trim();
            }
        }
        catch
        {
            /* ignore */
        }

        return null;
    }

    /// <summary>Extracts (BusinessName, OutletCode) from <c>PortalUser.ProfileJson</c> (vendor registration).</summary>
    public static (string? BusinessName, string? OutletCode) ResolveFromProfile(string? profileJson)
    {
        if (string.IsNullOrWhiteSpace(profileJson))
            return (null, null);
        try
        {
            using var doc = JsonDocument.Parse(profileJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return (null, null);

            string? businessName = null;
            string? outletCode = null;

            if (doc.RootElement.TryGetProperty("vendor", out var v) && v.ValueKind == JsonValueKind.Object)
            {
                if (v.TryGetProperty("registration", out var reg) && reg.ValueKind == JsonValueKind.Object)
                {
                    businessName ??= ReadString(reg, "businessName") ?? ReadString(reg, "displayName");
                    outletCode ??= ReadString(reg, "outletCode") ?? ReadString(reg, "vendorCode");
                }
                businessName ??= ReadString(v, "businessName") ?? ReadString(v, "displayName");
                outletCode ??= ReadString(v, "outletCode") ?? ReadString(v, "vendorCode");
            }

            businessName ??= ReadString(doc.RootElement, "businessName") ?? ReadString(doc.RootElement, "displayName");
            outletCode ??= ReadString(doc.RootElement, "outletCode") ?? ReadString(doc.RootElement, "vendorCode");

            return (
                string.IsNullOrWhiteSpace(businessName) ? null : businessName.Trim(),
                string.IsNullOrWhiteSpace(outletCode) ? null : outletCode.Trim()
            );
        }
        catch
        {
            return (null, null);
        }
    }

    /// <summary>
    /// Resolves vendor WhatsApp digits from <c>Product.CommerceJson</c> or <c>PortalUser.ProfileJson</c>
    /// (<c>vendor.registration.whatsappPhone</c>, falling back to <c>vendor.contacts[0].phone</c>).
    /// Normalizes 10-digit Indian mobile numbers by prefixing <c>91</c>.
    /// </summary>
    public static string? ResolveWhatsappDigits(string? commerceJson, string? profileJson)
    {
        var raw = TryReadWhatsappFromCommerce(commerceJson) ?? TryReadWhatsappFromProfile(profileJson);
        if (string.IsNullOrWhiteSpace(raw))
            return null;
        var digits = new string(raw.Where(char.IsDigit).ToArray());
        if (digits.Length == 0)
            return null;
        if (digits.Length == 10 && digits[0] >= '6' && digits[0] <= '9')
            return "91" + digits;
        return digits;
    }

    private static string? TryReadWhatsappFromCommerce(string? commerceJson)
    {
        if (string.IsNullOrWhiteSpace(commerceJson))
            return null;
        try
        {
            using var doc = JsonDocument.Parse(commerceJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return null;
            if (doc.RootElement.TryGetProperty("vendor", out var v) && v.ValueKind == JsonValueKind.Object)
            {
                return ReadString(v, "whatsappPhone")
                    ?? ReadString(v, "whatsappDigits")
                    ?? ReadString(v, "whatsapp")
                    ?? ReadString(v, "phone");
            }
        }
        catch
        {
            /* ignore */
        }
        return null;
    }

    private static string? TryReadWhatsappFromProfile(string? profileJson)
    {
        if (string.IsNullOrWhiteSpace(profileJson))
            return null;
        try
        {
            using var doc = JsonDocument.Parse(profileJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return null;
            if (doc.RootElement.TryGetProperty("vendor", out var v) && v.ValueKind == JsonValueKind.Object)
            {
                if (v.TryGetProperty("registration", out var reg) && reg.ValueKind == JsonValueKind.Object)
                {
                    var wa = ReadString(reg, "whatsappPhone") ?? ReadString(reg, "whatsapp");
                    if (!string.IsNullOrWhiteSpace(wa))
                        return wa;
                }
                var topWa = ReadString(v, "whatsappPhone") ?? ReadString(v, "whatsapp");
                if (!string.IsNullOrWhiteSpace(topWa))
                    return topWa;
                if (v.TryGetProperty("contacts", out var contacts) && contacts.ValueKind == JsonValueKind.Array)
                {
                    foreach (var c in contacts.EnumerateArray())
                    {
                        if (c.ValueKind != JsonValueKind.Object) continue;
                        var phone = ReadString(c, "phone");
                        if (!string.IsNullOrWhiteSpace(phone))
                            return phone;
                    }
                }
            }
            return ReadString(doc.RootElement, "whatsappPhone") ?? ReadString(doc.RootElement, "phone");
        }
        catch
        {
            return null;
        }
    }

    public static string? ResolveVendorCode(string? commerceJson, string? vendorPortalUserId)
    {
        var fromJson = TryReadFromCommerce(commerceJson);
        if (!string.IsNullOrWhiteSpace(fromJson))
            return fromJson.Trim();

        return string.IsNullOrWhiteSpace(vendorPortalUserId) ? null : vendorPortalUserId.Trim();
    }

    private static string? TryReadFromCommerce(string? commerceJson)
    {
        if (string.IsNullOrWhiteSpace(commerceJson))
            return null;
        try
        {
            using var doc = JsonDocument.Parse(commerceJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return null;

            if (doc.RootElement.TryGetProperty("vendor", out var v) && v.ValueKind == JsonValueKind.Object)
            {
                var code = ReadString(v, "vendorCode");
                if (!string.IsNullOrWhiteSpace(code))
                    return code;
                var outlet = ReadString(v, "outletCode");
                if (!string.IsNullOrWhiteSpace(outlet))
                    return outlet;
            }

            if (doc.RootElement.TryGetProperty("merchandising", out var m) && m.ValueKind == JsonValueKind.Object)
            {
                var mc = ReadString(m, "vendorCode");
                if (!string.IsNullOrWhiteSpace(mc))
                    return mc;
            }
        }
        catch
        {
            /* ignore */
        }

        return null;
    }

    private static string? ReadString(JsonElement obj, string name)
    {
        if (!obj.TryGetProperty(name, out var p) || p.ValueKind != JsonValueKind.String)
            return null;
        return p.GetString()?.Trim();
    }
}
