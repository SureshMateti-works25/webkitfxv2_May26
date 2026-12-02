namespace Commerce.Api.Entities;

public sealed class WhatsAppIngestionSource
{
    public string Id { get; set; } = string.Empty;
    public string TenantId { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    /// <summary>"group" (Baileys listener) or "direct_sender" (Meta Cloud API forward).</summary>
    public string SourceType { get; set; } = "group";
    /// <summary>Group JID (e.g. 120363...@g.us) or normalized WhatsApp digits (e.g. 919876543210).</summary>
    public string SourceKey { get; set; } = string.Empty;
    public string VendorPortalUserId { get; set; } = string.Empty;
    public string? DefaultCategoryId { get; set; }
    public string DefaultStatus { get; set; } = "draft";
    public long PriceMarkupFlatMinor { get; set; }
    public decimal PriceMarkupPercent { get; set; }
    public bool Enabled { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
