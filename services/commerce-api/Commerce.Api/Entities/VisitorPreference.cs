namespace Commerce.Api.Entities;

public sealed class VisitorPreference
{
    public string Id { get; set; } = string.Empty;
    public string TenantId { get; set; } = "t1";
    public string PortalUserId { get; set; } = string.Empty;
    public string ApplicationType { get; set; } = "sarees";
    public string PreferencesJson { get; set; } = "{}";
    public string DislikesJson { get; set; } = "[]";
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
