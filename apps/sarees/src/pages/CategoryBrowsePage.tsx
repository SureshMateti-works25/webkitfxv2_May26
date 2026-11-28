import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import {
  formatCommerceApiError,
  listCatalogCategories,
  listCatalogProducts,
  type CatalogCategoryRow,
  type CatalogProductCard,
} from "../lib/commerceApi.js";

const PAGE_SIZE = 24;

function displayTitleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function CategoryBrowsePage() {
  const { categorySlug } = useParams<{ categorySlug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const slug = categorySlug ? decodeURIComponent(categorySlug) : "";

  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const sort = searchParams.get("sort") ?? "published_desc";

  const [categories, setCategories] = useState<CatalogCategoryRow[] | null>(null);
  const [products, setProducts] = useState<CatalogProductCard[] | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setError(null);
      try {
        const cats = await listCatalogCategories();
        if (cancelled) return;
        setCategories(cats);
      } catch (e) {
        if (!cancelled) setError(formatCommerceApiError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (categories === null) {
      setProducts(null);
      return;
    }
    const cat = slug ? categories.find((c) => c.slug === slug) : null;
    if (!cat) {
      setProducts([]);
      setTotalCount(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await listCatalogProducts({
          categoryId: cat.id,
          includeSubtree: true,
          page,
          pageSize: PAGE_SIZE,
          sort,
        });
        if (!cancelled) {
          setProducts(res.items);
          setTotalCount(res.totalCount);
        }
      } catch (e) {
        if (!cancelled) setError(formatCommerceApiError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [categories, page, slug, sort]);

  const cat = slug && categories ? categories.find((c) => c.slug === slug) : undefined;
  const categoryTitle = cat?.label?.trim() || displayTitleFromSlug(slug);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  if (!slug) {
    return (
      <div className="browse-page browse-page--fullwidth">
        <p className="browse-page__error">Missing category.</p>
        <Link to="/">Back to home</Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className="browse-page browse-page--fullwidth">
        <p className="browse-page__error" role="alert">
          {error}
        </p>
        <Link to="/">Back to home</Link>
      </div>
    );
  }

  if (categories !== null && !categories.some((c) => c.slug === slug)) {
    return (
      <div className="browse-page browse-page--fullwidth">
        <p className="browse-page__error">Category not found.</p>
        <Link to="/">Back to home</Link>
      </div>
    );
  }

  return (
    <div className="browse-page browse-page--fullwidth">
      <nav className="browse-page__crumb">
        <Link to="/">Home</Link>
        <span aria-hidden="true"> / </span>
        <span>{categoryTitle}</span>
      </nav>
      <header className="browse-page__header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h1 className="browse-page__title">{categoryTitle}</h1>
          <p className="browse-page__lede">Curated sarees in this category and subcategories.</p>
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
          <span>Sort</span>
          <select
            value={sort}
            onChange={(e) => {
              const next = new URLSearchParams(searchParams);
              next.set("sort", e.target.value);
              next.set("page", "1");
              setSearchParams(next);
            }}
          >
            <option value="published_desc">Newest arrivals</option>
            <option value="trending">Featured / Premium</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="title_asc">Title: A–Z</option>
          </select>
        </label>
      </header>

      {products === null ? (
        <p className="browse-page__loading">Loading products…</p>
      ) : products.length === 0 ? (
        <p className="browse-page__empty">No products in this category yet.</p>
      ) : (
        <>
          <ul className="browse-product-grid">
            {products.map((p) => (
              <li key={p.id} className="browse-product-grid__cell">
                <CatalogGridProductCard product={p} skin="storefront" />
              </li>
            ))}
          </ul>
          {totalPages > 1 ? (
            <nav aria-label="Category pagination" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "1rem", marginTop: "1.5rem" }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.set("page", String(page - 1));
                  setSearchParams(next);
                }}
              >
                Previous
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.set("page", String(page + 1));
                  setSearchParams(next);
                }}
              >
                Next
              </button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
