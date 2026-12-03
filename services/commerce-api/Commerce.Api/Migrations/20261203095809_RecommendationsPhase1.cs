using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Commerce.Api.Migrations
{
    /// <inheritdoc />
    public partial class RecommendationsPhase1 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "recommendation_configs",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TenantId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ApplicationType = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    SchemaJson = table.Column<string>(type: "text", nullable: false),
                    RulesJson = table.Column<string>(type: "text", nullable: false),
                    Enabled = table.Column<bool>(type: "boolean", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_recommendation_configs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "visitor_activity_events",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TenantId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    PortalUserId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    VisitorKey = table.Column<string>(type: "character varying(96)", maxLength: 96, nullable: true),
                    ApplicationType = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ProductId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    EventType = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Region = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    Weight = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_visitor_activity_events", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "visitor_preferences",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TenantId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    PortalUserId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ApplicationType = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    PreferencesJson = table.Column<string>(type: "text", nullable: false),
                    DislikesJson = table.Column<string>(type: "text", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_visitor_preferences", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_recommendation_configs_TenantId_ApplicationType",
                table: "recommendation_configs",
                columns: new[] { "TenantId", "ApplicationType" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_visitor_activity_events_TenantId_ApplicationType_CreatedAt",
                table: "visitor_activity_events",
                columns: new[] { "TenantId", "ApplicationType", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_visitor_activity_events_TenantId_PortalUserId_CreatedAt",
                table: "visitor_activity_events",
                columns: new[] { "TenantId", "PortalUserId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_visitor_preferences_TenantId_PortalUserId_ApplicationType",
                table: "visitor_preferences",
                columns: new[] { "TenantId", "PortalUserId", "ApplicationType" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "recommendation_configs");

            migrationBuilder.DropTable(
                name: "visitor_activity_events");

            migrationBuilder.DropTable(
                name: "visitor_preferences");
        }
    }
}
