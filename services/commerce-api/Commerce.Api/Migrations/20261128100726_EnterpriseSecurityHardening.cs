using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Commerce.Api.Migrations
{
    /// <inheritdoc />
    public partial class EnterpriseSecurityHardening : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "IdempotencyKey",
                table: "storefront_orders",
                type: "character varying(128)",
                maxLength: 128,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "PasswordResetExpiresAt",
                table: "portal_users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PasswordResetTokenHash",
                table: "portal_users",
                type: "character varying(128)",
                maxLength: 128,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_storefront_orders_TenantId_IdempotencyKey",
                table: "storefront_orders",
                columns: new[] { "TenantId", "IdempotencyKey" },
                unique: true,
                filter: "\"IdempotencyKey\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_storefront_orders_TenantId_IdempotencyKey",
                table: "storefront_orders");

            migrationBuilder.DropColumn(
                name: "IdempotencyKey",
                table: "storefront_orders");

            migrationBuilder.DropColumn(
                name: "PasswordResetExpiresAt",
                table: "portal_users");

            migrationBuilder.DropColumn(
                name: "PasswordResetTokenHash",
                table: "portal_users");
        }
    }
}
