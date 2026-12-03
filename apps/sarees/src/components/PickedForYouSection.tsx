import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import {
  getForYouRecommendations,
  mediaAssetUrl,
  type ForYouResponse,
} from "../lib/commerceApi.js";

function formatInr(minor?: number | null): string {
  if (!minor || minor <= 0) return "";
  return `₹${Math.round(minor / 100).toLocaleString("en-IN")}`;
}

export function PickedForYouSection() {
  const { auth, getAccessToken } = useAuth();
  const [data, setData] = useState<ForYouResponse | null>(null);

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

  if (!data || data.items.length === 0) return null;

  return (
    <section style={{ maxWidth: 1240, margin: "24px auto 40px", padding: "0 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Picked For You</h2>
          {data.activeOccasions.length > 0 && (
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#9a3412" }}>
              Curated for {data.activeOccasions.join(" · ")}
            </p>
          )}
        </div>
        <Link to="/account/preferences" style={{ fontSize: 13, fontWeight: 600, textDecoration: "underline" }}>
          {data.hasPreferences ? "Update my style & skin tone" : "Personalize by skin tone, region & festivity"}
        </Link>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))", gap: 14 }}>
        {data.items.map((item) => {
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
    </section>
  );
}
