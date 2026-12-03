import { getAtPath } from "@webkitfxv2/core-engine";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import {
  formatCommerceApiError,
  getAdminRecommendationConfig,
  saveAdminRecommendationConfig,
} from "../lib/commerceApi.js";

export function AdminRecommendationsPage() {
  const { auth, getAccessToken } = useAuth();
  const token = getAccessToken();
  const currentRole =
    auth.status === "signedIn"
      ? String(getAtPath(auth.payload, "session.role") ?? "").trim().toLowerCase()
      : "";

  const [appType, setAppType] = useState("sarees");
  const [enabled, setEnabled] = useState(true);
  const [schemaJson, setSchemaJson] = useState("[]");
  const [rulesJson, setRulesJson] = useState("{}");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    const t = getAccessToken();
    if (!t || currentRole !== "admin") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const cfg = await getAdminRecommendationConfig(t, appType);
      setEnabled(cfg.enabled);
      try {
        setSchemaJson(JSON.stringify(JSON.parse(cfg.schemaJson), null, 2));
      } catch {
        setSchemaJson(cfg.schemaJson);
      }
      try {
        setRulesJson(JSON.stringify(JSON.parse(cfg.rulesJson), null, 2));
      } catch {
        setRulesJson(cfg.rulesJson);
      }
    } catch (e) {
      setError(formatCommerceApiError(e));
    } finally {
      setLoading(false);
    }
  }, [appType, currentRole, getAccessToken]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const t = getAccessToken();
    if (!t) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      JSON.parse(schemaJson);
      JSON.parse(rulesJson);
      await saveAdminRecommendationConfig(t, {
        applicationType: appType,
        enabled,
        schemaJson,
        rulesJson,
      });
      setNotice(`Saved recommendation configuration for "${appType}".`);
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setSaving(false);
    }
  }

  if (auth.status !== "signedIn" || !token || currentRole !== "admin") {
    return (
      <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 720, margin: "0 auto" }}>
        <h1>Recommendations &amp; Personalization Config</h1>
        <p>
          Admin access required. <Link to="/login">Sign in as Admin</Link>.
        </p>
      </div>
    );
  }

  return (
    <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 1080, margin: "0 auto" }}>
      <h1 style={{ marginTop: 0 }}>Recommendations &amp; Personalization Config</h1>
      <p style={{ color: "#6b7280", fontSize: 14 }}>
        Configure preference questions, skin-tone/color rules, regional weaves, and cultural/festival calendars per application type.
      </p>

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

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
          <span>Application Type:</span>
          <select
            value={appType}
            onChange={(e) => setAppType(e.target.value)}
            style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
          >
            <option value="sarees">sarees</option>
            <option value="groceries">groceries</option>
            <option value="cafe">cafe</option>
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>Recommendations Enabled</span>
        </label>
      </div>

      {loading ? (
        <p>Loading configuration...</p>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} style={{ display: "grid", gap: 16 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
            <strong>Visitor Preference Form Schema (JSON)</strong>
            <textarea
              rows={12}
              value={schemaJson}
              onChange={(e) => setSchemaJson(e.target.value)}
              style={{ fontFamily: "monospace", fontSize: 12, padding: 10, borderRadius: 8, border: "1px solid #d1d5db" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
            <strong>Matching Rules &amp; Festival Calendar (JSON)</strong>
            <textarea
              rows={12}
              value={rulesJson}
              onChange={(e) => setRulesJson(e.target.value)}
              style={{ fontFamily: "monospace", fontSize: 12, padding: 10, borderRadius: 8, border: "1px solid #d1d5db" }}
            />
          </label>

          <div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : "Save Config"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
