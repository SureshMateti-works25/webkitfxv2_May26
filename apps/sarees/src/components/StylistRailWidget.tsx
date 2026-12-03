import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import {
  askStyleFinder,
  mediaAssetUrl,
  type RecommendationItem,
} from "../lib/commerceApi.js";

function formatInr(minor?: number | null): string {
  if (!minor || minor <= 0) return "";
  return `₹${Math.round(minor / 100).toLocaleString("en-IN")}`;
}

const QUICK_CHIPS = [
  "Banarasi silk under ₹4000",
  "Pastel organza",
  "Festive gold border",
];

export function StylistRailWidget() {
  const { getAccessToken } = useAuth();
  const [query, setQuery] = useState("");
  const [summary, setSummary] = useState<string | null>(null);
  const [items, setItems] = useState<RecommendationItem[] | null>(null);
  const [loading, setLoading] = useState(false);

  async function runQuery(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setLoading(true);
    try {
      const res = await askStyleFinder(
        { applicationType: "sarees", query: trimmed, limit: 4 },
        getAccessToken()
      );
      setSummary(res.summary);
      setItems(res.items);
    } catch {
      setSummary("Could not reach stylist right now.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runQuery(query);
  }

  function clearResults() {
    setQuery("");
    setSummary(null);
    setItems(null);
  }

  return (
    <section
      aria-label="Ask Your Saree Stylist"
      style={{
        background: "linear-gradient(180deg, #fffbeb 0%, #ffffff 100%)",
        border: "1px solid #fde68a",
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <strong style={{ fontSize: 13, color: "#78350f" }}>Ask Your Saree Stylist</strong>
        <Link
          to="/account/preferences"
          style={{ fontSize: 11, fontWeight: 600, color: "#9a3412", textDecoration: "underline" }}
        >
          My style
        </Link>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "flex", gap: 6 }}>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. pastel under ₹4000..."
          style={{
            flex: 1,
            minWidth: 0,
            padding: "6px 8px",
            borderRadius: 6,
            border: "1px solid #d1d5db",
            fontSize: 12,
            background: "#fff",
          }}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading || !query.trim()}
          style={{ padding: "6px 10px", fontSize: 12 }}
        >
          {loading ? "..." : "Find"}
        </button>
      </form>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => void runQuery(chip)}
            style={{
              fontSize: 11,
              padding: "2px 7px",
              borderRadius: 999,
              border: "1px solid #fcd34d",
              background: "#fff",
              color: "#78350f",
              cursor: "pointer",
            }}
          >
            {chip}
          </button>
        ))}
      </div>

      {items !== null && (
        <div style={{ marginTop: 10, borderTop: "1px solid #fde68a", paddingTop: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: "#9a3412" }}>{summary}</span>
            <button
              type="button"
              onClick={clearResults}
              style={{
                fontSize: 11,
                border: "none",
                background: "transparent",
                color: "#7c2d12",
                textDecoration: "underline",
                cursor: "pointer",
                padding: 0,
              }}
            >
              Clear
            </button>
          </div>

          {items.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: "#6b7280" }}>No matches found.</p>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {items.map((item) => {
                const img = item.primaryImageUrl ? mediaAssetUrl(item.primaryImageUrl) : null;
                return (
                  <Link
                    key={item.productId}
                    to={`/p/${item.slug}`}
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      textDecoration: "none",
                      color: "inherit",
                      padding: 6,
                      borderRadius: 8,
                      border: "1px solid #e5e7eb",
                      background: "#fff",
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 56,
                        borderRadius: 6,
                        overflow: "hidden",
                        background: "#f3f4f6",
                        flexShrink: 0,
                      }}
                    >
                      {img ? (
                        <img src={img} alt={item.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      ) : null}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          lineHeight: 1.25,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                        }}
                      >
                        {item.title}
                      </div>
                      {item.minPriceMinor ? (
                        <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
                          {formatInr(item.minPriceMinor)}
                        </div>
                      ) : null}
                      {item.reasons[0] ? (
                        <div style={{ fontSize: 10, color: "#9a3412", marginTop: 2 }}>
                          {item.reasons[0]}
                        </div>
                      ) : null}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
