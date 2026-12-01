import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import {
  listCatalogProducts,
  mediaAssetUrl,
  type CatalogProductCard,
} from "../lib/commerceApi.js";

type BoutiqueGroup = {
  vendorCode: string;
  count: number;
  previewImage: string | null;
};

export function BoutiquePage() {
  const { vendorKey } = useParams<{ vendorKey?: string }>();
  const decodedVendor = vendorKey ? decodeURIComponent(vendorKey).trim() : "";

  const [sort, setSort] = useState("published_desc");
  const [items, setItems] = useState<CatalogProductCard[] | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError(null);
    void listCatalogProducts({
      vendor: decodedVendor || undefined,
      page: 1,
      pageSize: decodedVendor ? 48 : 60,
      sort,
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotalCount(res.totalCount);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load boutique sarees.");
      });
    return () => {
      cancelled = true;
    };
  }, [decodedVendor, sort]);

  const boutiqueGroups = useMemo<BoutiqueGroup[]>(() => {
    if (decodedVendor || !items) return [];
    const map = new Map<string, BoutiqueGroup>();
    for (const p of items) {
      const code = p.vendorCode?.trim();
      if (!code) continue;
      const existing = map.get(code);
      if (existing) {
        existing.count += 1;
        if (!existing.previewImage && p.heroStorageKey) {
          existing.previewImage = mediaAssetUrl(p.heroStorageKey);
        }
      } else {
        map.set(code, {
          vendorCode: code,
          count: 1,
          previewImage: p.heroStorageKey ? mediaAssetUrl(p.heroStorageKey) : null,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [decodedVendor, items]);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: decodedVendor ? `${decodedVendor} — Sarees Boutique` : "Nistta Saree Boutiques",
          url: shareUrl,
        });
        return;
      } catch {
        // Fall back to clipboard copy if user dismissed or share failed
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  if (!decodedVendor) {
    return (
      <section className="boutique-page">
        <header className="boutique-hero">
          <div className="boutique-hero__copy">
            <p className="boutique-hero__eyebrow">Partner Network</p>
            <h1 className="boutique-hero__title">Boutiques &amp; Weaver Studios</h1>
            <p className="boutique-hero__desc">
              Explore sarees grouped by verified boutique and weaving studio. Tap any boutique to view its full
              collection.
            </p>
          </div>
          <div className="boutique-hero__actions">
            <Link to="/search" className="shell-btn shell-btn--outline">
              Search all sarees
            </Link>
          </div>
        </header>

        {error ? (
          <p className="vendor-products-page__error" role="alert">
            {error}
          </p>
        ) : null}

        {items === null && !error ? (
          <p className="boutique-page__status">Loading boutiques…</p>
        ) : null}

        {items && boutiqueGroups.length === 0 ? (
          <div className="boutique-page__empty">
            <p>No boutique storefronts are published yet.</p>
            <Link to="/explore" className="shell-btn shell-btn--primary">
              Explore catalogue
            </Link>
          </div>
        ) : null}

        {boutiqueGroups.length > 0 ? (
          <div className="boutique-directory-grid">
            {boutiqueGroups.map((b) => (
              <Link
                key={b.vendorCode}
                to={`/boutique/${encodeURIComponent(b.vendorCode)}`}
                className="boutique-directory-card"
              >
                <div className="boutique-directory-card__media">
                  {b.previewImage ? (
                    <img src={b.previewImage} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span className="boutique-directory-card__placeholder">Sarees</span>
                  )}
                </div>
                <div className="boutique-directory-card__body">
                  <span className="boutique-directory-card__badge">Verified Boutique</span>
                  <h2 className="boutique-directory-card__name">{b.vendorCode}</h2>
                  <p className="boutique-directory-card__meta">
                    {b.count} {b.count === 1 ? "saree" : "sarees"} available →
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section className="boutique-page">
      <nav className="boutique-breadcrumb" aria-label="Breadcrumb">
        <Link to="/boutique">← All Boutiques</Link>
      </nav>

      <header className="boutique-hero">
        <div className="boutique-hero__copy">
          <p className="boutique-hero__eyebrow">Verified Saree Boutique</p>
          <h1 className="boutique-hero__title">{decodedVendor}</h1>
          <p className="boutique-hero__desc">
            {items === null
              ? "Loading collection…"
              : `${totalCount} ${totalCount === 1 ? "saree" : "sarees"} curated by ${decodedVendor}`}
          </p>
        </div>

        <div className="boutique-hero__actions">
          <label className="boutique-sort">
            <span className="sr-only">Sort sarees</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort boutique sarees">
              <option value="published_desc">Newest first</option>
              <option value="trending">Trending</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </label>
          <button type="button" className="shell-btn shell-btn--outline" onClick={() => void handleShare()}>
            {copied ? "Link copied!" : "Share boutique"}
          </button>
        </div>
      </header>

      {error ? (
        <p className="vendor-products-page__error" role="alert">
          {error}
        </p>
      ) : null}

      {items === null && !error ? (
        <p className="boutique-page__status">Loading sarees from {decodedVendor}…</p>
      ) : null}

      {items && items.length === 0 ? (
        <div className="boutique-page__empty">
          <p>No active sarees found for &ldquo;{decodedVendor}&rdquo;.</p>
          <Link to="/boutique" className="shell-btn shell-btn--primary">
            Browse all boutiques
          </Link>
        </div>
      ) : null}

      {items && items.length > 0 ? (
        <div className="catalog-grid">
          {items.map((product) => (
            <CatalogGridProductCard key={product.id} product={product} skin="storefront" />
          ))}
        </div>
      ) : null}
    </section>
  );
}
