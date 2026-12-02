namespace Commerce.Api.Entities;

public sealed class WhatsAppIngestionLog
{
    public string Id { get; set; } = string.Empty;
    public string TenantId { get; set; } = string.Empty;
    public string? SourceId { get; set; }
    public string SourceType { get; set; } = string.Empty;
    public string SourceKey { get; set; } = string.Empty;
    public string? SenderPhone { get; set; }
    public string? ProductId { get; set; }
    public string Status { get; set; } = "created";
    public string? ParsedTitle { get; set; }
    public long? ParsedPriceMinor { get; set; }
    public int MediaCount { get; set; }
    public string? RawText { get; set; }
    public string? ErrorMessage { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
