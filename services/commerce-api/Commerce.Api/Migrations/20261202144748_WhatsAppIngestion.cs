using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Commerce.Api.Migrations
{
    /// <inheritdoc />
    public partial class WhatsAppIngestion : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "whatsapp_ingestion_logs",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TenantId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    SourceId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    SourceType = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    SourceKey = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    SenderPhone = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    ProductId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    Status = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    ParsedTitle = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: true),
                    ParsedPriceMinor = table.Column<long>(type: "bigint", nullable: true),
                    MediaCount = table.Column<int>(type: "integer", nullable: false),
                    RawText = table.Column<string>(type: "text", nullable: true),
                    ErrorMessage = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_whatsapp_ingestion_logs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "whatsapp_ingestion_sources",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TenantId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Label = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    SourceType = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    SourceKey = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    VendorPortalUserId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    DefaultCategoryId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    DefaultStatus = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    PriceMarkupFlatMinor = table.Column<long>(type: "bigint", nullable: false),
                    PriceMarkupPercent = table.Column<decimal>(type: "numeric(6,2)", precision: 6, scale: 2, nullable: false),
                    Enabled = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_whatsapp_ingestion_sources", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_whatsapp_ingestion_logs_TenantId_CreatedAt",
                table: "whatsapp_ingestion_logs",
                columns: new[] { "TenantId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_whatsapp_ingestion_sources_TenantId_SourceType_SourceKey",
                table: "whatsapp_ingestion_sources",
                columns: new[] { "TenantId", "SourceType", "SourceKey" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "whatsapp_ingestion_logs");

            migrationBuilder.DropTable(
                name: "whatsapp_ingestion_sources");
        }
    }
}
