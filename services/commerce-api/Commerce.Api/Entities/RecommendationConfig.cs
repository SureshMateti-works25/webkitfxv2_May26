namespace Commerce.Api.Entities;

public sealed class RecommendationConfig
{
    public string Id { get; set; } = string.Empty;
    public string TenantId { get; set; } = "t1";
    public string ApplicationType { get; set; } = "sarees";
    public string SchemaJson { get; set; } = "[]";
    public string RulesJson { get; set; } = "{}";
    public bool Enabled { get; set; } = true;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
