import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import { resolveCatalogProductDetail, type CatalogProductCard } from "../lib/commerceApi.js";

const FAV_PREFIX = "pdp:favorite:";

function readFavoriteProductIds(): string[] {
  const ids: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(FAV_PREFIX) && window.localStorage.getItem(k) === "1") {
        const pid = k.slice(FAV_PREFIX.length).trim();
        if (pid) ids.push(pid);
      }
    }
  } catch {
    /* ignore */
  }
  return ids;
}

export function FavouritesPage() {
  const [items, setItems] = useState<CatalogProductCard[] | null>(null);

  const loadFavorites = async () => {
    const ids = readFavoriteProductIds();
    if (ids.length === 0) {
      setItems([]);
      return;
    }
    const resolved = await Promise.all(ids.map((id) => resolveCatalogProductDetail(id).catch(() => null)));
    setItems(resolved.filter((p): p is NonNullable<typeof p> => p !== null));
  };

  useEffect(() => {
    void loadFavorites();
  }, []);

  const removeFav = (id: string) => {
    try {
      window.localStorage.removeItem(`${FAV_PREFIX}${id}`);
    } catch {
      /* ignore */
    }
    setItems((prev) => (prev ? prev.filter((p) => p.id !== id) : []));
  };

  return (
    <section className="browse-page browse-page--fullwidth">
      <header className="browse-page__header">
        <h1 className="browse-page__title">Saved favourites</h1>
        <p className="browse-page__lede">Sarees you shortlisted while browsing this store.</p>
      </header>

      {items === null ? (
        <p className="browse-page__loading">Loading saved sarees…</p>
      ) : items.length === 0 ? (
        <div className="cart-page__empty">
          <p>You have not saved any sarees yet. Tap Favorite on any saree page to shortlist it here.</p>
          <Link to="/search" className="cart-page__cta">
            Browse catalogue
          </Link>
        </div>
      ) : (
        <ul className="browse-product-grid">
          {items.map((p) => (
            <li key={p.id} className="browse-product-grid__cell">
              <CatalogGridProductCard product={p} skin="storefront" />
              <div style={{ marginTop: "0.45rem", textAlign: "right" }}>
                <button type="button" className="cart-page__linkish" onClick={() => removeFav(p.id)}>
                  Remove from favourites
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
