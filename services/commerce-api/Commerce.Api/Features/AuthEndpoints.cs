using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Commerce.Api.Audit;
using Commerce.Api.Auth;
using Commerce.Api.Data;
using Commerce.Api.Entities;
using Commerce.Api.Infrastructure;
using Commerce.Api.Orders;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using WebkitFx.Platform.Tenancy;

namespace Commerce.Api.Features;

public static class AuthEndpoints
{
    private const string DefaultTenantId = "t1";
    private static readonly HashSet<string> SensitiveProfileKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "credentials",
        "password",
        "confirmPassword",
        "currentPassword",
        "newPassword",
        "resetToken"
    };

    public static void MapAuthV1(this WebApplication app)
    {
        app.MapPost("/api/v1/auth/register", Register)
            .RequireRateLimiting("auth-tight")
            .WithName("AuthRegister");
        app.MapPost("/api/v1/auth/login", Login)
            .RequireRateLimiting("auth-tight")
            .WithName("AuthLogin");
        app.MapGet("/api/v1/auth/me", GetMe)
            .RequireAuthorization()
            .WithName("AuthMe");
        app.MapPost("/api/v1/auth/password/change", ChangePassword)
            .RequireAuthorization()
            .WithName("AuthChangePassword");
        app.MapPost("/api/v1/auth/password/forgot/request", RequestForgotPassword)
            .RequireRateLimiting("auth-tight")
            .WithName("AuthForgotPasswordRequest");
        app.MapPost("/api/v1/auth/password/forgot", ForgotPassword)
            .RequireRateLimiting("auth-tight")
            .WithName("AuthForgotPassword");
    }

    private static string ResolveAuthTenantId(HttpRequest req, ITenantContext tenantContext)
    {
        var resolved = req.ResolveTenantId(tenantContext);
        return string.IsNullOrWhiteSpace(resolved) ? DefaultTenantId : resolved.Trim();
    }

    private static string? SanitizeProfileJson(JsonElement? profile)
    {
        if (!profile.HasValue || profile.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            return null;

        try
        {
            var node = JsonNode.Parse(profile.Value.GetRawText());
            StripSensitiveKeys(node);
            return node?.ToJsonString();
        }
        catch
        {
            return null;
        }
    }

    private static void StripSensitiveKeys(JsonNode? node)
    {
        if (node is JsonObject obj)
        {
            foreach (var key in obj.Select(kv => kv.Key).ToList())
            {
                if (SensitiveProfileKeys.Contains(key))
                {
                    obj.Remove(key);
                }
                else
                {
                    StripSensitiveKeys(obj[key]);
                }
            }
        }
        else if (node is JsonArray arr)
        {
            foreach (var item in arr)
            {
                StripSensitiveKeys(item);
            }
        }
    }

    private static async Task<IResult> Register(
        RegisterRequest body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IPasswordHasher<PortalUser> passwordHasher,
        PortalJwtIssuer jwtIssuer,
        IOptions<JwtOptions> jwtOptions,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantId = ResolveAuthTenantId(req, tenantContext);
        var validation = ValidateRegister(body);
        if (validation is not null)
        {
            await audit.RecordAsync(
                AuditActions.AuthRegister,
                "failure",
                tenantId,
                null,
                "portal_user",
                null,
                new { reason = "validation" },
                req.HttpContext,
                ct);
            return validation;
        }

        var norm = NormalizeEmail(body.Email);
        if (await db.PortalUsers.AnyAsync(u => u.TenantId == tenantId && u.NormalizedEmail == norm, ct))
        {
            await audit.RecordAsync(
                AuditActions.AuthRegister,
                "failure",
                tenantId,
                null,
                "portal_user",
                null,
                new { reason = "email_exists", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Conflict(new { error = "An account with this email already exists." });
        }

        var role = (body.Role?.Trim().ToLowerInvariant() ?? "shopper") == "vendor" ? "vendor" : "shopper";
        var id = "u_" + Guid.NewGuid().ToString("N")[..12];
        var user = new PortalUser
        {
            Id = id,
            TenantId = tenantId,
            Email = body.Email.Trim(),
            NormalizedEmail = norm,
            PasswordHash = "",
            Role = role,
            ProfileJson = SanitizeProfileJson(body.Profile),
            CreatedAt = DateTimeOffset.UtcNow,
            LoginDisabled = false
        };
        user.PasswordHash = passwordHasher.HashPassword(user, body.Password);

        db.PortalUsers.Add(user);
        await db.SaveChangesAsync(ct);

        var hours = Math.Clamp(jwtOptions.Value.AccessTokenHours, 1, 720);
        var token = jwtIssuer.IssueAccessToken(user.Id, user.Email, user.Role, TimeSpan.FromHours(hours), tenantId);

        await audit.RecordAsync(
            AuditActions.AuthRegister,
            "success",
            tenantId,
            user.Id,
            "portal_user",
            user.Id,
            new { role = user.Role, emailDomain = EmailDomain(user.Email) },
            req.HttpContext,
            ct);

        return Results.Created("/api/v1/auth/me", new AuthResponse(
            token.AccessToken,
            "Bearer",
            (token.ExpiresAtUtc - DateTimeOffset.UtcNow).TotalSeconds,
            user.Id,
            user.Email,
            user.Role));
    }

    private static async Task<IResult> Login(
        LoginRequest body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IPasswordHasher<PortalUser> passwordHasher,
        PortalJwtIssuer jwtIssuer,
        IOptions<JwtOptions> jwtOptions,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantId = ResolveAuthTenantId(req, tenantContext);
        if (string.IsNullOrWhiteSpace(body.Email) || string.IsNullOrWhiteSpace(body.Password))
        {
            await audit.RecordAsync(
                AuditActions.AuthLogin,
                "failure",
                tenantId,
                null,
                "portal_user",
                null,
                new { reason = "validation" },
                req.HttpContext,
                ct);
            return Results.BadRequest(new { error = "Email and password are required." });
        }

        var norm = NormalizeEmail(body.Email);
        var user = await db.PortalUsers
            .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.NormalizedEmail == norm, ct);

        if (user is null)
        {
            await audit.RecordAsync(
                AuditActions.AuthLogin,
                "failure",
                tenantId,
                null,
                "portal_user",
                null,
                new { reason = "unknown_user", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Json(new { error = "Invalid email or password." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var verify = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, body.Password);
        if (verify == PasswordVerificationResult.Failed)
        {
            await audit.RecordAsync(
                AuditActions.AuthLogin,
                "failure",
                tenantId,
                null,
                "portal_user",
                null,
                new { reason = "bad_password", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Json(new { error = "Invalid email or password." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        if (user.LoginDisabled)
        {
            await audit.RecordAsync(
                AuditActions.AuthLogin,
                "failure",
                tenantId,
                user.Id,
                "portal_user",
                user.Id,
                new { reason = "login_disabled", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Json(
                new { error = "This account has been disabled. Contact support if you need help." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (verify == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = passwordHasher.HashPassword(user, body.Password);
            await db.SaveChangesAsync(ct);
        }

        var hours = Math.Clamp(jwtOptions.Value.AccessTokenHours, 1, 720);
        var token = jwtIssuer.IssueAccessToken(user.Id, user.Email, user.Role, TimeSpan.FromHours(hours), tenantId);

        await audit.RecordAsync(
            AuditActions.AuthLogin,
            "success",
            tenantId,
            user.Id,
            "portal_user",
            user.Id,
            new { role = user.Role, emailDomain = EmailDomain(user.Email) },
            req.HttpContext,
            ct);

        return Results.Ok(new AuthResponse(
            token.AccessToken,
            "Bearer",
            (token.ExpiresAtUtc - DateTimeOffset.UtcNow).TotalSeconds,
            user.Id,
            user.Email,
            user.Role));
    }

    private static async Task<IResult> GetMe(
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantFail = await TenantGate.RequireTenantAsync(req.HttpContext, tenantContext, audit, ct);
        if (tenantFail is not null)
            return tenantFail;
        var tenantId = req.ResolveTenantId(tenantContext)!;

        var actorUserId = req.HttpContext.User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? req.HttpContext.User.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(actorUserId))
            return Results.Unauthorized();

        var user = await db.PortalUsers.AsNoTracking()
            .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.Id == actorUserId, ct);
        if (user is null)
            return Results.NotFound();

        JsonElement? profile = null;
        if (!string.IsNullOrWhiteSpace(user.ProfileJson))
        {
            try
            {
                var sanitized = SanitizeProfileJson(JsonDocument.Parse(user.ProfileJson).RootElement);
                if (!string.IsNullOrWhiteSpace(sanitized))
                {
                    using var doc = JsonDocument.Parse(sanitized);
                    profile = doc.RootElement.Clone();
                }
            }
            catch
            {
                profile = null;
            }
        }

        return Results.Ok(new
        {
            userId = user.Id,
            email = user.Email,
            role = user.Role,
            tenantId = user.TenantId,
            createdAt = user.CreatedAt,
            profile
        });
    }

    private static IResult? ValidateRegister(RegisterRequest body)
    {
        if (string.IsNullOrWhiteSpace(body.Email) || string.IsNullOrWhiteSpace(body.Password))
            return Results.BadRequest(new { error = "Email and password are required." });

        if (body.Password.Length < 8)
            return Results.BadRequest(new { error = "Password must be at least 8 characters." });

        if (!new EmailAddressAttribute().IsValid(body.Email.Trim()))
            return Results.BadRequest(new { error = "Invalid email address." });

        var role = body.Role?.Trim().ToLowerInvariant() ?? "shopper";
        if (role is not ("shopper" or "vendor"))
            return Results.BadRequest(new { error = "Role must be shopper or vendor." });

        return null;
    }

    private static async Task<IResult> ChangePassword(
        ChangePasswordRequest body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IPasswordHasher<PortalUser> passwordHasher,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantId = ResolveAuthTenantId(req, tenantContext);
        var actorUserId = req.HttpContext.User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? req.HttpContext.User.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(actorUserId))
            return Results.Unauthorized();

        if (string.IsNullOrWhiteSpace(body.CurrentPassword) || string.IsNullOrWhiteSpace(body.NewPassword))
            return Results.BadRequest(new { error = "Current password and new password are required." });
        if (body.NewPassword.Length < 8)
            return Results.BadRequest(new { error = "New password must be at least 8 characters." });

        var user = await db.PortalUsers.FirstOrDefaultAsync(u => u.TenantId == tenantId && u.Id == actorUserId, ct);
        if (user is null)
            return Results.NotFound(new { error = "Account not found." });
        if (user.LoginDisabled)
            return Results.Json(
                new { error = "This account has been disabled. Contact support if you need help." },
                statusCode: StatusCodes.Status403Forbidden);

        var verify = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, body.CurrentPassword);
        if (verify == PasswordVerificationResult.Failed)
        {
            await audit.RecordAsync(
                AuditActions.AuthPasswordChange,
                "failure",
                tenantId,
                user.Id,
                "portal_user",
                user.Id,
                new { reason = "bad_current_password" },
                req.HttpContext,
                ct);
            return Results.Json(new { error = "Current password is incorrect." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        user.PasswordHash = passwordHasher.HashPassword(user, body.NewPassword);
        await db.SaveChangesAsync(ct);

        await audit.RecordAsync(
            AuditActions.AuthPasswordChange,
            "success",
            tenantId,
            user.Id,
            "portal_user",
            user.Id,
            new { via = "self_service" },
            req.HttpContext,
            ct);

        return Results.Ok(new { message = "Password updated." });
    }

    private static async Task<IResult> RequestForgotPassword(
        ForgotPasswordRequestCode body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IOptions<OrderEmailOptions> emailOptions,
        IWebHostEnvironment env,
        AuditLogWriter audit,
        ILoggerFactory loggerFactory,
        CancellationToken ct)
    {
        var tenantId = ResolveAuthTenantId(req, tenantContext);
        if (string.IsNullOrWhiteSpace(body.Email) || !new EmailAddressAttribute().IsValid(body.Email.Trim()))
            return Results.BadRequest(new { error = "A valid email address is required." });

        var norm = NormalizeEmail(body.Email);
        var user = await db.PortalUsers
            .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.NormalizedEmail == norm, ct);

        if (user is not null && !user.LoginDisabled)
        {
            var code = GenerateResetCode();
            user.PasswordResetTokenHash = HashResetToken(code);
            user.PasswordResetExpiresAt = DateTimeOffset.UtcNow.AddMinutes(15);
            await db.SaveChangesAsync(ct);

            var logger = loggerFactory.CreateLogger("Commerce.Api.Auth");
            await WriteResetCodeOutboxAsync(env, emailOptions.Value, user.Email, code, logger, ct);
        }

        await audit.RecordAsync(
            AuditActions.AuthPasswordForgot,
            "success",
            tenantId,
            null,
            "portal_user",
            null,
            new { step = "request_code", emailDomain = EmailDomain(body.Email), userFound = user is not null },
            req.HttpContext,
            ct);

        return Results.Ok(new
        {
            message = "If an account exists for that email, a verification code has been sent (valid for 15 minutes)."
        });
    }

    private static async Task<IResult> ForgotPassword(
        ForgotPasswordRequest body,
        HttpRequest req,
        ITenantContext tenantContext,
        CommerceDbContext db,
        IPasswordHasher<PortalUser> passwordHasher,
        AuditLogWriter audit,
        CancellationToken ct)
    {
        var tenantId = ResolveAuthTenantId(req, tenantContext);
        if (string.IsNullOrWhiteSpace(body.Email)
            || string.IsNullOrWhiteSpace(body.ResetToken)
            || string.IsNullOrWhiteSpace(body.NewPassword))
        {
            return Results.BadRequest(new { error = "Email, verification code, and new password are required." });
        }
        if (body.NewPassword.Length < 8)
            return Results.BadRequest(new { error = "New password must be at least 8 characters." });
        if (!new EmailAddressAttribute().IsValid(body.Email.Trim()))
            return Results.BadRequest(new { error = "Invalid email address." });

        var norm = NormalizeEmail(body.Email);
        var user = await db.PortalUsers
            .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.NormalizedEmail == norm, ct);

        if (user is null
            || user.LoginDisabled
            || string.IsNullOrWhiteSpace(user.PasswordResetTokenHash)
            || !user.PasswordResetExpiresAt.HasValue
            || user.PasswordResetExpiresAt.Value < DateTimeOffset.UtcNow)
        {
            await audit.RecordAsync(
                AuditActions.AuthPasswordForgot,
                "failure",
                tenantId,
                user?.Id,
                "portal_user",
                user?.Id,
                new { step = "verify_code", reason = "invalid_or_expired", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Json(
                new { error = "Verification code is invalid or expired. Request a new code and try again." },
                statusCode: StatusCodes.Status400BadRequest);
        }

        var candidateHash = HashResetToken(body.ResetToken.Trim());
        var expectedBytes = Encoding.UTF8.GetBytes(user.PasswordResetTokenHash);
        var actualBytes = Encoding.UTF8.GetBytes(candidateHash);
        if (expectedBytes.Length != actualBytes.Length
            || !CryptographicOperations.FixedTimeEquals(expectedBytes, actualBytes))
        {
            await audit.RecordAsync(
                AuditActions.AuthPasswordForgot,
                "failure",
                tenantId,
                user.Id,
                "portal_user",
                user.Id,
                new { step = "verify_code", reason = "mismatch", emailDomain = EmailDomain(body.Email) },
                req.HttpContext,
                ct);
            return Results.Json(
                new { error = "Verification code is invalid or expired. Request a new code and try again." },
                statusCode: StatusCodes.Status400BadRequest);
        }

        user.PasswordHash = passwordHasher.HashPassword(user, body.NewPassword);
        user.PasswordResetTokenHash = null;
        user.PasswordResetExpiresAt = null;
        await db.SaveChangesAsync(ct);

        await audit.RecordAsync(
            AuditActions.AuthPasswordForgot,
            "success",
            tenantId,
            user.Id,
            "portal_user",
            user.Id,
            new { step = "reset_complete", emailDomain = EmailDomain(body.Email) },
            req.HttpContext,
            ct);

        return Results.Ok(new
        {
            message = "Password has been reset. You can now sign in with your new password."
        });
    }

    private static string GenerateResetCode()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        Span<byte> buf = stackalloc byte[8];
        RandomNumberGenerator.Fill(buf);
        Span<char> chars = stackalloc char[8];
        for (var i = 0; i < chars.Length; i++)
            chars[i] = alphabet[buf[i] % alphabet.Length];
        return new string(chars);
    }

    private static string HashResetToken(string raw)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(raw.Trim().ToUpperInvariant()));
        return Convert.ToHexString(bytes);
    }

    private static async Task WriteResetCodeOutboxAsync(
        IWebHostEnvironment env,
        OrderEmailOptions options,
        string toEmail,
        string code,
        ILogger logger,
        CancellationToken ct)
    {
        try
        {
            var outboxRoot = Path.Combine(
                env.ContentRootPath,
                (options.OutboxDirectory ?? "uploads/order-emails").Trim().TrimStart('/', '\\'));
            Directory.CreateDirectory(outboxRoot);
            var safeEmail = toEmail.Replace('@', '_').Replace('.', '_');
            var path = Path.Combine(outboxRoot, $"{DateTime.UtcNow:yyyyMMddHHmmss}_reset_{safeEmail}.eml");
            var eml = new StringBuilder();
            eml.AppendLine($"From: {options.FromAddress}");
            eml.AppendLine($"To: {toEmail}");
            eml.AppendLine("Subject: [Nistta] Password reset verification code");
            eml.AppendLine("Content-Type: text/plain; charset=utf-8");
            eml.AppendLine();
            eml.AppendLine($"Your Nistta verification code is: {code}");
            eml.AppendLine("This code expires in 15 minutes.");
            await File.WriteAllTextAsync(path, eml.ToString(), ct);
            logger.LogInformation("Password reset code queued in outbox for {EmailDomain}", EmailDomain(toEmail));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not write password reset code outbox file.");
        }
    }

    private static string NormalizeEmail(string email) => email.Trim().ToUpperInvariant();

    private static string? EmailDomain(string email)
    {
        var t = email.Trim();
        var i = t.LastIndexOf('@');
        return i > 0 && i < t.Length - 1 ? t[(i + 1)..] : null;
    }

    public sealed class RegisterRequest
    {
        public string Email { get; set; } = "";
        public string Password { get; set; } = "";
        public string Role { get; set; } = "shopper";
        public JsonElement? Profile { get; set; }
    }

    public sealed class LoginRequest
    {
        public string Email { get; set; } = "";
        public string Password { get; set; } = "";
    }

    public sealed class ChangePasswordRequest
    {
        public string CurrentPassword { get; set; } = "";
        public string NewPassword { get; set; } = "";
    }

    public sealed class ForgotPasswordRequestCode
    {
        public string Email { get; set; } = "";
    }

    public sealed class ForgotPasswordRequest
    {
        public string Email { get; set; } = "";
        public string ResetToken { get; set; } = "";
        public string NewPassword { get; set; } = "";
    }

    private sealed record AuthResponse(
        string AccessToken,
        string TokenType,
        double ExpiresIn,
        string UserId,
        string Email,
        string Role);
}
