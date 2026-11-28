using System.Security.Claims;
using Commerce.Api.Audit;
using Microsoft.AspNetCore.Http;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Infrastructure;

public static class TenantGate
{
    public static async Task<IResult?> RequireTenantAsync(
        HttpContext http,
        ITenantContext tenantContext,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantId = http.Request.ResolveTenantId(tenantContext);
        var fail = TenantResolutionExtensions.RequireTenant(tenantId);
        if (fail is not null)
        {
            await audit.RecordAsync(
                AuditActions.TenantMissing,
                "failure",
                tenantId: null,
                actorUserId: AuditLogWriter.ActorFromPrincipal(http.User),
                resourceType: "http",
                resourceId: http.Request.Path.Value,
                detail: new { reason = "missing_tenant", method = http.Request.Method },
                http,
                ct);
            return fail;
        }

        if (http.User.Identity?.IsAuthenticated == true)
        {
            var tokenTenant = http.User.FindFirstValue("tid");
            if (!string.IsNullOrWhiteSpace(tokenTenant)
                && !string.Equals(tokenTenant.Trim(), tenantId, StringComparison.Ordinal))
            {
                await audit.RecordAsync(
                    AuditActions.TenantMissing,
                    "failure",
                    tenantId,
                    actorUserId: AuditLogWriter.ActorFromPrincipal(http.User),
                    resourceType: "http",
                    resourceId: http.Request.Path.Value,
                    detail: new { reason = "tenant_claim_mismatch", tokenTenant, requestTenant = tenantId },
                    http,
                    ct);
                return Results.Json(
                    new { error = "Access token tenant does not match X-Tenant-Id." },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        return null;
    }
}
