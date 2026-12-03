import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import {
  askStyleFinder,
  getForYouRecommendations,
  mediaAssetUrl,
  type ForYouResponse,
  type RecommendationItem,
} from "../lib/commerceApi.js";

function formatInr(minor?: number | null): string {
  if (!minor || minor <= 0) return "";
  return `₹${Math.round(minor / 100).toLocaleString("en-IN")}`;
}

const EXAMPLE_PROMPTS = [
  "Banarasi silk under ₹4000",
  "Lightweight pastel organza",
  "Festive gold border saree",
];

export function PickedForYouSection() {
  const { auth, getAccessToken } = useAuth();
  const [data, setData] = useState<ForYouResponse | null>(null);
  const [query, setQuery] = useState("");
  const [stylistSummary, setStylistSummary] = useState<string | null>(null);
  const [stylistItems, setStylistItems] = useState<RecommendationItem[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let active = true;
    const token = getAccessToken();
    void getForYouRecommendations({ appType: "sarees", limit: 6 }, token)
      .then((res) => {
        if (active && res.enabled && res.items.length > 0) {
          setData(res);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [auth.status, getAccessToken]);

  async function runStylistQuery(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setSearching(true);
    try {
      const res = await askStyleFinder(
        { applicationType: "sarees", query: trimmed, limit: 8 },
        getAccessToken()
      );
      setStylistSummary(res.summary);
      setStylistItems(res.items);
    } catch {
      setStylistSummary("Could not run style finder right now.");
    } finally {
      setSearching(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runStylistQuery(query);
  }

  function clearStylist() {
    setQuery("");
    setStylistSummary(null);
    setStylistItems(null);
  }

  const displayItems = stylistItems ?? data?.items ?? [];
  if (!data && displayItems.length === 0) return null;

  return (
    <section style={{ maxWidth: 1240, margin: "24px auto 40px", padding: "0 16px" }}>
      <div
        style={{
          background: "#fffbeb",
          border: "1px solid #fde68a",
          borderRadius: 12,
          padding: "14px 16px",
          marginBottom: 18,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15, color: "#78350f" }}>Ask Your Saree Stylist</strong>
          <Link to="/account/preferences" style={{ fontSize: 12, fontWeight: 600, textDecoration: "underline", color: "#9a3412" }}>
            {data?.hasPreferences ? "Update my style & skin tone" : "Personalize by skin tone, region & festivity"}
          </Link>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. lightweight pastel saree under ₹4000 for wedding..."
            style={{
              flex: "1 1 260px",
              padding: "9px 12px",
              borderRadius: 8,
              border: "1px solid #d1d5db",
              fontSize: 14,
              background: "#fff",
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={searching || !query.trim()}>
            {searching ? "Finding..." : "Find Sarees"}
          </button>
          {stylistItems !== null && (
            <button type="button" className="btn btn-secondary" onClick={clearStylist}>
              Reset
            </button>
          )}
        </form>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {EXAMPLE_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void runStylistQuery(p)}
              style={{
                fontSize: 12,
                padding: "4px 10px",
                borderRadius: 999,
                border: "1px solid #fcd34d",
                background: "#fff",
                color: "#78350f",
                cursor: "pointer",
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>
            {stylistItems !== null ? "Stylist Picks" : "Picked For You"}
          </h2>
          {stylistSummary ? (
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#9a3412" }}>{stylistSummary}</p>
          ) : data && data.activeOccasions.length > 0 ? (
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#9a3412" }}>
              Curated for {data.activeOccasions.join(" · ")}
            </p>
          ) : null}
        </div>
      </div>

      {displayItems.length === 0 ? (
        <p style={{ color: "#6b7280", fontSize: 14 }}>
          No sarees matched that exact request. Try broadening your price or keywords, or click Reset.
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))", gap: 14 }}>
          {displayItems.map((item) => {
            const img = item.primaryImageUrl ? mediaAssetUrl(item.primaryImageUrl) : null;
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
                  {img ? (
                    <img src={img} alt={item.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  ) : null}
                </div>
                <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.3 }}>{item.title}</div>
                  {item.minPriceMinor ? (
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{formatInr(item.minPriceMinor)}</div>
                  ) : null}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {item.reasons.slice(0, 2).map((r) => (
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
      )}
    </section>
  );
}
