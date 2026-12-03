namespace Commerce.Api.Entities;

public sealed class VisitorActivityEvent
{
    public string Id { get; set; } = string.Empty;
    public string TenantId { get; set; } = "t1";
    public string? PortalUserId { get; set; }
    public string? VisitorKey { get; set; }
    public string ApplicationType { get; set; } = "sarees";
    public string ProductId { get; set; } = string.Empty;
    public string EventType { get; set; } = "view";
    public string? Region { get; set; }
    public int Weight { get; set; } = 1;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
