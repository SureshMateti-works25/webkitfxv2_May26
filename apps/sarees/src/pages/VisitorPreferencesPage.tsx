import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import { analyzeSkinToneFromImage, type SkinToneAnalysis } from "../lib/skinToneAnalyzer.js";
import {
  formatCommerceApiError,
  getForYouRecommendations,
  getRecommendationSchema,
  getVisitorPreferences,
  mediaAssetUrl,
  saveVisitorPreferences,
  type ForYouResponse,
  type PreferenceSchemaField,
} from "../lib/commerceApi.js";

function formatInr(minor?: number | null): string {
  if (!minor || minor <= 0) return "";
  return `₹${Math.round(minor / 100).toLocaleString("en-IN")}`;
}

export function VisitorPreferencesPage() {
  const { auth, getAccessToken } = useAuth();
  const [searchParams] = useSearchParams();
  const appType = (searchParams.get("appType") ?? "sarees").trim().toLowerCase() || "sarees";
  const token = getAccessToken();

  const [schema, setSchema] = useState<PreferenceSchemaField[]>([]);
  const [prefs, setPrefs] = useState<Record<string, string | string[]>>({});
  const [dislikes, setDislikes] = useState<string[]>([]);
  const [forYou, setForYou] = useState<ForYouResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [skinFile, setSkinFile] = useState<File | null>(null);
  const [skinPreviewUrl, setSkinPreviewUrl] = useState<string | null>(null);
  const [skinAnalysis, setSkinAnalysis] = useState<SkinToneAnalysis | null>(null);
  const [analyzingSkin, setAnalyzingSkin] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const schemaRes = await getRecommendationSchema(appType);
      setSchema(schemaRes.schema ?? []);
      const t = getAccessToken();
      if (t) {
        const [prefRes, recRes] = await Promise.all([
          getVisitorPreferences(t, appType),
          getForYouRecommendations({ appType, limit: 8 }, t),
        ]);
        setPrefs(prefRes.preferences ?? {});
        setDislikes(prefRes.dislikes ?? []);
        setForYou(recRes);
      }
    } catch (e) {
      setError(formatCommerceApiError(e));
    } finally {
      setLoading(false);
    }
  }, [appType, getAccessToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function toggleMulti(key: string, value: string) {
    setPrefs((prev) => {
      const curr = Array.isArray(prev[key]) ? (prev[key] as string[]) : [];
      const next = curr.includes(value) ? curr.filter((v) => v !== value) : [...curr, value];
      return { ...prev, [key]: next };
    });
  }

  async function runSkinAnalysis(file: File, samplePoint?: { xNorm: number; yNorm: number }) {
    setAnalyzingSkin(true);
    setError(null);
    try {
      const result = await analyzeSkinToneFromImage(file, samplePoint);
      setSkinAnalysis(result);
      setPrefs((p) => ({ ...p, skinTone: result.skinTone }));
      setNotice(`Detected ${result.label} (${result.undertone}) on-device. Click "Save My Preferences" to apply.`);
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setAnalyzingSkin(false);
    }
  }

  function handleSkinPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (skinPreviewUrl) URL.revokeObjectURL(skinPreviewUrl);
    setSkinFile(file);
    setSkinPreviewUrl(URL.createObjectURL(file));
    void runSkinAnalysis(file);
  }

  function handlePreviewTap(e: MouseEvent<HTMLImageElement>) {
    if (!skinFile) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    void runSkinAnalysis(skinFile, { xNorm, yNorm });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const t = getAccessToken();
    if (!t) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveVisitorPreferences(t, {
        applicationType: appType,
        preferences: prefs,
        dislikes,
      });
      const recRes = await getForYouRecommendations({ appType, limit: 8 }, t);
      setForYou(recRes);
      setNotice("Preferences saved! Your personalized recommendations have been updated below.");
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setSaving(false);
    }
  }

  if (auth.status !== "signedIn" || !token) {
    return (
      <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 720, margin: "0 auto" }}>
        <h1>My Style &amp; Preferences</h1>
        <p>
          Please <Link to="/login">sign in</Link> to save your skin tone, physique, region, festivity calendar, and personal taste preferences.
        </p>
      </div>
    );
  }

  return (
    <div className="page-shell" style={{ padding: "24px 16px", maxWidth: 1060, margin: "0 auto" }}>
      <div style={{ marginBottom: 18 }}>
        <h1 style={{ margin: 0 }}>My Style &amp; Preferences</h1>
        <p style={{ margin: "6px 0 0", color: "var(--text-muted, #6b7280)", fontSize: 14 }}>
          Tell us your skin tone, drape preference, region, cultural calendar, likes, and dislikes. We curate sarees closest to your style.
        </p>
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

      {loading ? (
        <p>Loading your style profile...</p>
      ) : (
        <>
          <section
            style={{
              background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)",
              border: "1px solid #fde68a",
              borderRadius: 12,
              padding: 16,
              marginBottom: 18,
              display: "flex",
              flexWrap: "wrap",
              gap: 16,
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ flex: "1 1 280px" }}>
              <div style={{ fontWeight: 700, fontSize: 15, color: "#78350f" }}>
                On-Device AI Skin Tone &amp; Undertone Analyzer
              </div>
              <p style={{ margin: "4px 0 10px", fontSize: 13, color: "#92400e" }}>
                Upload a selfie or arm photo — analyzed 100% locally in your browser (never uploaded) to detect your undertone and flattering saree colors.
              </p>
              <label
                style={{
                  display: "inline-block",
                  padding: "8px 14px",
                  borderRadius: 8,
                  background: "#7c2d12",
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {analyzingSkin ? "Analyzing..." : "Detect from Selfie / Photo"}
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={handleSkinPhotoChange}
                  style={{ display: "none" }}
                />
              </label>
            </div>

            {skinPreviewUrl && (
              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <img
                  src={skinPreviewUrl}
                  alt="Tap cheek or forehead to sample"
                  title="Tap cheek or wrist to re-sample"
                  onClick={handlePreviewTap}
                  style={{
                    width: 84,
                    height: 84,
                    objectFit: "cover",
                    borderRadius: 10,
                    border: "2px solid #b45309",
                    cursor: "crosshair",
                  }}
                />
                {skinAnalysis && (
                  <div style={{ fontSize: 13 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                      <span
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: "50%",
                          background: skinAnalysis.swatchHex,
                          border: "1px solid #78350f",
                          display: "inline-block",
                        }}
                      />
                      <span>{skinAnalysis.label}</span>
                    </div>
                    <div style={{ color: "#78350f", marginTop: 2 }}>Undertone: {skinAnalysis.undertone}</div>
                    <div style={{ color: "#92400e", marginTop: 4 }}>
                      Best colors: {skinAnalysis.recommendedColors.join(", ")}
                    </div>
                    <div style={{ fontSize: 11, color: "#a16207", marginTop: 2 }}>
                      Tip: tap your cheek or wrist on the thumbnail to fine-tune.
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <form
          onSubmit={(e) => void handleSave(e)}
          style={{
            background: "var(--surface-card, #fff)",
            border: "1px solid var(--border-subtle, #e5e7eb)",
            borderRadius: 12,
            padding: 20,
            display: "grid",
            gap: 18,
            marginBottom: 28,
          }}
        >
          {schema.map((field) => (
            <div key={field.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ fontWeight: 600, fontSize: 14 }}>{field.label}</label>
              {field.type === "select" && (
                <select
                  value={typeof prefs[field.key] === "string" ? (prefs[field.key] as string) : ""}
                  onChange={(e) => setPrefs((p) => ({ ...p, [field.key]: e.target.value }))}
                  style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db", maxWidth: 420 }}
                >
                  <option value="">Not specified</option>
                  {(field.options ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
              {field.type === "multi" && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {(field.options ?? []).map((opt) => {
                    const selected = Array.isArray(prefs[field.key]) && (prefs[field.key] as string[]).includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => toggleMulti(field.key, opt.value)}
                        style={{
                          padding: "6px 12px",
                          borderRadius: 999,
                          border: selected ? "1px solid #7c2d12" : "1px solid #d1d5db",
                          background: selected ? "#fef3c7" : "#fff",
                          color: selected ? "#7c2d12" : "#374151",
                          fontWeight: selected ? 600 : 400,
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        {selected ? "✓ " : ""}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {field.type === "text" && (
                <input
                  type="text"
                  value={typeof prefs[field.key] === "string" ? (prefs[field.key] as string) : ""}
                  onChange={(e) => setPrefs((p) => ({ ...p, [field.key]: e.target.value }))}
                  style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #d1d5db", maxWidth: 420 }}
                />
              )}
            </div>
          ))}

          {dislikes.length > 0 && (
            <div style={{ fontSize: 13, color: "#6b7280" }}>
              Hidden products: {dislikes.length}{" "}
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "2px 8px", fontSize: 12, marginLeft: 8 }}
                onClick={() => setDislikes([])}
              >
                Reset hidden items
              </button>
            </div>
          )}

          <div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : "Save My Preferences"}
            </button>
          </div>
        </form>
        </>
      )}

      {forYou && forYou.items.length > 0 && (
        <section>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0 }}>Picked For You</h2>
            {forYou.activeOccasions.length > 0 && (
              <span style={{ fontSize: 13, color: "#9a3412" }}>
                Upcoming festivities: {forYou.activeOccasions.join(" · ")}
              </span>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 16 }}>
            {forYou.items.map((item) => {
              const imgUrl = item.primaryImageUrl ? mediaAssetUrl(item.primaryImageUrl) : null;
              return (
                <Link
                  key={item.productId}
                  to={`/p/${item.slug}`}
                  style={{
                    textDecoration: "none",
                    color: "inherit",
                    border: "1px solid #e5e7eb",
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "#fff",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div style={{ aspectRatio: "3 / 4", background: "#f3f4f6", overflow: "hidden" }}>
                    {imgUrl ? (
                      <img src={imgUrl} alt={item.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : null}
                  </div>
                  <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.3 }}>{item.title}</div>
                    {item.minPriceMinor ? (
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{formatInr(item.minPriceMinor)}</div>
                    ) : null}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {item.reasons.map((r) => (
                        <span
                          key={r}
                          style={{
                            fontSize: 11,
                            padding: "2px 6px",
                            borderRadius: 4,
                            background: "#fef3c7",
                            color: "#7c2d12",
                          }}
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
