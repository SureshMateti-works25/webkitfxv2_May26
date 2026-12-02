import { getAtPath } from "@webkitfxv2/core-engine";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import {
  deleteWhatsAppSource,
  formatCommerceApiError,
  listAdminPortalUsers,
  listCatalogCategories,
  listWhatsAppLogs,
  listWhatsAppSources,
  testWhatsAppIngest,
  upsertWhatsAppSource,
  type CatalogCategoryRow,
  type CommercePortalUserDirectoryRow,
  type WhatsAppIngestionLog,
  type WhatsAppIngestionSource,
} from "../lib/commerceApi.js";

function formatTime(iso: string): string {
  const d = Date.parse(iso);
  if (Number.isNaN(d)) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function AdminWhatsAppIngestionPage() {
  const { auth, getAccessToken } = useAuth();
  const token = getAccessToken();
  const currentRole =
    auth.status === "signedIn"
      ? String(getAtPath(auth.payload, "session.role") ?? "").trim().toLowerCase()
      : "";
  const currentEmail =
    auth.status === "signedIn"
      ? String(getAtPath(auth.payload, "session.email") ?? "").trim()
      : "";

  const [sources, setSources] = useState<WhatsAppIngestionSource[]>([]);
  const [logs, setLogs] = useState<WhatsAppIngestionLog[]>([]);
  const [vendors, setVendors] = useState<CommercePortalUserDirectoryRow[]>([]);
  const [categories, setCategories] = useState<CatalogCategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Source form state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [label, setLabel] = useState("");
  const [sourceType, setSourceType] = useState<"group" | "direct_sender">("group");
  const [sourceKey, setSourceKey] = useState("");
  const [vendorPortalUserId, setVendorPortalUserId] = useState("");
  const [defaultCategoryId, setDefaultCategoryId] = useState("");
  const [defaultStatus, setDefaultStatus] = useState<"draft" | "active">("draft");
  const [markupFlatInr, setMarkupFlatInr] = useState("0");
  const [markupPercent, setMarkupPercent] = useState("0");
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  // Test ingest state
  const [testSourceKey, setTestSourceKey] = useState("");
  const [testSourceType, setTestSourceType] = useState<"group" | "direct_sender">("group");
  const [testSenderPhone, setTestSenderPhone] = useState("");
  const [testText, setTestText] = useState(
    "🌸 Fancy Banarasi Alfi Semi-Katan Soft Silk Saree\n🌸 Embroidery Floral butta work all over the saree\n🌸 Contrast Temple border\n🌸 Pallu with tassels\n🌸 With blouse\n\nPrice: Rs.1250+shipping\n\n🌸 Size\n🌸 Saree length with blouse - 6.40 meter\n🌸 Blouse length - 0.85 meter"
  );
  const [testFiles, setTestFiles] = useState<File[]>([]);
  const [testing, setTesting] = useState(false);

  const loadAll = useCallback(async () => {
    const t = getAccessToken();
    if (!t || currentRole !== "admin") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [srcList, logList, vendorList, catList] = await Promise.all([
        listWhatsAppSources(t),
        listWhatsAppLogs(t),
        listAdminPortalUsers(t, { role: "vendor" }),
        listCatalogCategories(),
      ]);
      setSources(srcList);
      setLogs(logList);
      setVendors(vendorList);
      setCategories(catList);
      if (!vendorPortalUserId && vendorList.length > 0) {
        setVendorPortalUserId(vendorList[0].id);
      }
      if (!testSourceKey && srcList.length > 0) {
        setTestSourceKey(srcList[0].sourceKey);
        setTestSourceType(srcList[0].sourceType);
      }
    } catch (e) {
      setError(formatCommerceApiError(e));
    } finally {
      setLoading(false);
    }
  }, [currentRole, getAccessToken, testSourceKey, vendorPortalUserId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function resetForm() {
    setEditingId(undefined);
    setLabel("");
    setSourceType("group");
    setSourceKey("");
    setDefaultCategoryId("");
    setDefaultStatus("draft");
    setMarkupFlatInr("0");
    setMarkupPercent("0");
    setEnabled(true);
  }

  function startEdit(s: WhatsAppIngestionSource) {
    setEditingId(s.id);
    setLabel(s.label);
    setSourceType(s.sourceType);
    setSourceKey(s.sourceKey);
    setVendorPortalUserId(s.vendorPortalUserId);
    setDefaultCategoryId(s.defaultCategoryId ?? "");
    setDefaultStatus(s.defaultStatus === "active" ? "active" : "draft");
    setMarkupFlatInr(String(Math.round((s.priceMarkupFlatMinor ?? 0) / 100)));
    setMarkupPercent(String(s.priceMarkupPercent ?? 0));
    setEnabled(s.enabled);
    setNotice(null);
    setError(null);
  }

  async function handleSaveSource(e: FormEvent) {
    e.preventDefault();
    const t = getAccessToken();
    if (!t) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const flatMinor = Math.round((Number(markupFlatInr) || 0) * 100);
      const pct = Number(markupPercent) || 0;
      const saved = await upsertWhatsAppSource(t, {
        id: editingId,
        label: label.trim() || sourceKey.trim(),
        sourceType,
        sourceKey: sourceKey.trim(),
        vendorPortalUserId,
        defaultCategoryId: defaultCategoryId || null,
        defaultStatus,
        priceMarkupFlatMinor: flatMinor,
        priceMarkupPercent: pct,
        enabled,
      });
      setNotice(`Saved source "${saved.label}" (${saved.sourceType}: ${saved.sourceKey}).`);
      resetForm();
      await loadAll();
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSource(id: string) {
    const t = getAccessToken();
    if (!t) return;
    setError(null);
    setNotice(null);
    try {
      await deleteWhatsAppSource(t, id);
      setNotice("Source deleted.");
      await loadAll();
    } catch (err) {
      setError(formatCommerceApiError(err));
    }
  }

  async function handleTestIngest(e: FormEvent) {
    e.preventDefault();
    const t = getAccessToken();
    if (!t) return;
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await testWhatsAppIngest(t, {
        sourceType: testSourceType,
        sourceKey: testSourceKey.trim(),
        senderPhone: testSenderPhone.trim() || undefined,
        text: testText,
        files: testFiles,
      });
      if (result.status === "created") {
        setNotice(`Created product "${result.title ?? result.productId}" (status: ${result.status}).`);
      } else {
        setNotice(`Test ingest result: ${result.status}${result.error ? ` — ${result.error}` : ""}`);
      }
      setTestFiles([]);
      await loadAll();
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setTesting(false);
    }
  }

  if (auth.status !== "signedIn" || !token) {
    return (
      <div className="page-shell" style={{ padding: "24px 16px" }}>
        <h1>WhatsApp Ingestion</h1>
        <p>
          Please <Link to="/login">sign in as an Admin</Link> to manage WhatsApp ingestion sources.
        </p>
      </div>
    );
  }

  if (currentRole !== "admin") {
    return (
      <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 720, margin: "0 auto" }}>
        <h1>WhatsApp Ingestion</h1>
        <div style={{ padding: "14px 16px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca" }}>
          You are currently signed in as <strong>{currentRole || "non-admin"}</strong> ({currentEmail || "unknown"}).
          This page requires an <strong>Admin</strong> account. Please sign out from the profile menu and{" "}
          <Link to="/login" style={{ textDecoration: "underline", color: "inherit" }}>
            sign in with your Admin account
          </Link>
          .
        </div>
      </div>
    );
  }

  const formatVendorDisplay = (v: CommercePortalUserDirectoryRow) => {
    const name = v.businessName?.trim() || "";
    const code = v.vendorCode?.trim() || "";
    const title = name && code ? `${name} (${code})` : name || code;
    return title ? `${title} — ${v.email}` : v.email;
  };

  const vendorLabelById = new Map(
    vendors.map((v) => [v.id, formatVendorDisplay(v)])
  );

  return (
    <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 1120, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0 }}>WhatsApp Product Ingestion</h1>
          <p style={{ margin: "4px 0 0", color: "var(--text-muted, #6b7280)", fontSize: 14 }}>
            Option A (Meta Cloud API forward-to-bot) &amp; Option B (Baileys Group Listener) → Auto-create saree products under a configured vendor.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void loadAll()} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && (
        <div style={{ padding: "10px 14px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca", marginBottom: 16 }}>
          {error}
        </div>
      )}
      {notice && (
        <div style={{ padding: "10px 14px", borderRadius: 8, background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", marginBottom: 16 }}>
          {notice}
        </div>
      )}

      {/* Source Form */}
      <section style={{ background: "var(--surface-card, #fff)", border: "1px solid var(--border-subtle, #e5e7eb)", borderRadius: 12, padding: 18, marginBottom: 24 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>
          {editingId ? "Edit Ingestion Source" : "Add WhatsApp Ingestion Source"}
        </h2>
        <form onSubmit={(e) => void handleSaveSource(e)} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Label</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Banarasi Wholesale Group"
              required
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Source Type</span>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as "group" | "direct_sender")}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            >
              <option value="group">Option B: WhatsApp Group JID</option>
              <option value="direct_sender">Option A: Direct Sender Phone</option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>{sourceType === "group" ? "Group JID (from /groups)" : "Sender Phone (digits, e.g. 9198...)"}</span>
            <input
              type="text"
              value={sourceKey}
              onChange={(e) => setSourceKey(e.target.value)}
              placeholder={sourceType === "group" ? "120363012345678901@g.us" : "919876543210"}
              required
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Target Vendor</span>
            <select
              value={vendorPortalUserId}
              onChange={(e) => setVendorPortalUserId(e.target.value)}
              required
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            >
              <option value="">Select vendor...</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {formatVendorDisplay(v)}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Default Category (fallback)</span>
            <select
              value={defaultCategoryId}
              onChange={(e) => setDefaultCategoryId(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            >
              <option value="">Auto-detect from title</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Created Product Status</span>
            <select
              value={defaultStatus}
              onChange={(e) => setDefaultStatus(e.target.value as "draft" | "active")}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            >
              <option value="draft">Draft (review before publish)</option>
              <option value="active">Active (publish immediately)</option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Flat Markup (INR ₹)</span>
            <input
              type="number"
              min="0"
              value={markupFlatInr}
              onChange={(e) => setMarkupFlatInr(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Percent Markup (%)</span>
            <input
              type="number"
              min="0"
              step="0.5"
              value={markupPercent}
              onChange={(e) => setMarkupPercent(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
            />
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, paddingTop: 20 }}>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>Enabled</span>
          </label>

          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 10, marginTop: 4 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Update Source" : "Save Source"}
            </button>
            {editingId && (
              <button type="button" className="btn btn-secondary" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Sources Table */}
      <section style={{ background: "var(--surface-card, #fff)", border: "1px solid var(--border-subtle, #e5e7eb)", borderRadius: 12, padding: 18, marginBottom: 24, overflowX: "auto" }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Configured Sources ({sources.length})</h2>
        {sources.length === 0 ? (
          <p style={{ color: "#6b7280", fontSize: 14 }}>No WhatsApp sources configured yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>
                <th style={{ padding: "8px 6px" }}>Label</th>
                <th style={{ padding: "8px 6px" }}>Type</th>
                <th style={{ padding: "8px 6px" }}>Source Key</th>
                <th style={{ padding: "8px 6px" }}>Vendor</th>
                <th style={{ padding: "8px 6px" }}>Status</th>
                <th style={{ padding: "8px 6px" }}>Markup</th>
                <th style={{ padding: "8px 6px" }}>Enabled</th>
                <th style={{ padding: "8px 6px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                  <td style={{ padding: "8px 6px", fontWeight: 500 }}>{s.label}</td>
                  <td style={{ padding: "8px 6px" }}>{s.sourceType}</td>
                  <td style={{ padding: "8px 6px", fontFamily: "monospace", fontSize: 12 }}>{s.sourceKey}</td>
                  <td style={{ padding: "8px 6px" }}>{vendorLabelById.get(s.vendorPortalUserId) ?? s.vendorPortalUserId}</td>
                  <td style={{ padding: "8px 6px" }}>{s.defaultStatus}</td>
                  <td style={{ padding: "8px 6px" }}>
                    +₹{Math.round((s.priceMarkupFlatMinor ?? 0) / 100)} / +{s.priceMarkupPercent ?? 0}%
                  </td>
                  <td style={{ padding: "8px 6px" }}>{s.enabled ? "Yes" : "No"}</td>
                  <td style={{ padding: "8px 6px", display: "flex", gap: 8 }}>
                    <button type="button" className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => startEdit(s)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "4px 8px", fontSize: 12, color: "#b91c1c" }}
                      onClick={() => void handleDeleteSource(s.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Test Ingest */}
      <section style={{ background: "var(--surface-card, #fff)", border: "1px solid var(--border-subtle, #e5e7eb)", borderRadius: 12, padding: 18, marginBottom: 24 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Test Ingest Batch</h2>
        <form onSubmit={(e) => void handleTestIngest(e)} style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              <span>Source Type</span>
              <select
                value={testSourceType}
                onChange={(e) => setTestSourceType(e.target.value as "group" | "direct_sender")}
                style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
              >
                <option value="group">group</option>
                <option value="direct_sender">direct_sender</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              <span>Source Key (Group JID or Phone)</span>
              <input
                type="text"
                value={testSourceKey}
                onChange={(e) => setTestSourceKey(e.target.value)}
                required
                placeholder="120363...@g.us or 9198..."
                style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              <span>Sender Phone (optional)</span>
              <input
                type="text"
                value={testSenderPhone}
                onChange={(e) => setTestSenderPhone(e.target.value)}
                placeholder="9198..."
                style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
              />
            </label>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Forwarded WhatsApp Caption / Text</span>
            <textarea
              rows={6}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db", fontFamily: "inherit" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            <span>Images / Video (optional)</span>
            <input
              type="file"
              multiple
              accept="image/*,video/*"
              onChange={(e) => setTestFiles(Array.from(e.target.files ?? []))}
            />
          </label>

          <div>
            <button type="submit" className="btn btn-primary" disabled={testing}>
              {testing ? "Ingesting..." : "Run Test Ingest"}
            </button>
          </div>
        </form>
      </section>

      {/* Logs Table */}
      <section style={{ background: "var(--surface-card, #fff)", border: "1px solid var(--border-subtle, #e5e7eb)", borderRadius: 12, padding: 18, overflowX: "auto" }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Recent Ingestion Logs ({logs.length})</h2>
        {logs.length === 0 ? (
          <p style={{ color: "#6b7280", fontSize: 14 }}>No ingestion events recorded yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>
                <th style={{ padding: "8px 6px" }}>Time</th>
                <th style={{ padding: "8px 6px" }}>Source</th>
                <th style={{ padding: "8px 6px" }}>Sender</th>
                <th style={{ padding: "8px 6px" }}>Media</th>
                <th style={{ padding: "8px 6px" }}>Status</th>
                <th style={{ padding: "8px 6px" }}>Product / Note</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                  <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{formatTime(log.createdAt)}</td>
                  <td style={{ padding: "8px 6px", fontFamily: "monospace", fontSize: 12 }}>
                    {log.sourceType}: {log.sourceKey}
                  </td>
                  <td style={{ padding: "8px 6px" }}>{log.senderPhone || "-"}</td>
                  <td style={{ padding: "8px 6px" }}>{log.mediaCount}</td>
                  <td style={{ padding: "8px 6px", fontWeight: 600 }}>{log.status}</td>
                  <td style={{ padding: "8px 6px" }}>
                    {log.productId ? (
                      <Link to={`/vendor/products/${log.productId}`}>Edit Product ({log.productId.slice(0, 8)}…)</Link>
                    ) : (
                      <span style={{ color: "#6b7280" }}>{log.errorMessage || (log.rawText ? log.rawText.slice(0, 80) : "-")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
