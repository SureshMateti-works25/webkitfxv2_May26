import { JsonForm } from "@webkitfxv2/react-renderer";
import { getAtPath, type FormDefinition } from "@webkitfxv2/core-engine";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import { searchFiltersForm } from "../config/forms/index.js";
import { getShell } from "../config/getShell.js";
import { listCatalogProducts, type CatalogProductCard, type ListCatalogProductsParams } from "../lib/commerceApi.js";

type ActiveFilter = { label: string; value: string };

const PAGE_SIZE = 24;

function readFieldMap(form: FormDefinition): Record<string, { label?: string; props?: Record<string, unknown> }> {
  return (form.fields ?? {}) as Record<string, { label?: string; props?: Record<string, unknown> }>;
}

function buildSearchParamsFromValues(values: Record<string, unknown>): Record<string, string> {
  const filterObj = (getAtPath(values, "filters") ?? {}) as Record<string, unknown>;
  const formFields = readFieldMap(searchFiltersForm);
  const out: Record<string, string> = {};
  for (const fieldId of Object.keys(formFields)) {
    const field = formFields[fieldId];
    const paramName = String(field?.props?.searchParam ?? "").trim();
    const value = String(filterObj[fieldId] ?? "").trim();
    if (paramName && value) out[paramName] = value;
  }
  return out;
}

function seedValuesFromUrl(searchParams: URLSearchParams): Record<string, unknown> {
  const formFields = readFieldMap(searchFiltersForm);
  const filters: Record<string, string> = {};
  for (const fieldId of Object.keys(formFields)) {
    const paramName = String(formFields[fieldId]?.props?.searchParam ?? "").trim();
    if (!paramName) continue;
    const v = searchParams.get(paramName);
    if (v) filters[fieldId] = v;
  }
  return { filters };
}

function activeFiltersFromParams(searchParams: URLSearchParams): ActiveFilter[] {
  const formFields = readFieldMap(searchFiltersForm);
  const out: ActiveFilter[] = [];
  for (const fieldId of Object.keys(formFields)) {
    const paramName = String(formFields[fieldId]?.props?.searchParam ?? "").trim();
    if (!paramName) continue;
    const value = (searchParams.get(paramName) ?? "").trim();
    if (!value) continue;
    const label = formFields[fieldId]?.label ?? fieldId;
    out.push({ label, value });
  }
  return out;
}

export function SearchPage() {
  const shell = getShell();
  const copy = shell.screens.search;
  const [searchParams, setSearchParams] = useSearchParams();
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<CatalogProductCard[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const sort = searchParams.get("sort") ?? "published_desc";

  const seedValues = useMemo(() => seedValuesFromUrl(searchParams), [searchParams]);
  const filters = useMemo(() => activeFiltersFromParams(searchParams), [searchParams]);

  const executeSearch = useCallback(async (paramsObj: URLSearchParams) => {
    setError(null);
    setLoading(true);
    try {
      const apiParams: ListCatalogProductsParams = {
        page: Math.max(1, Number(paramsObj.get("page") ?? "1") || 1),
        pageSize: PAGE_SIZE,
        sort: paramsObj.get("sort") ?? "published_desc",
        q: paramsObj.get("q") || undefined,
        sku: paramsObj.get("sku") || undefined,
        vendor: paramsObj.get("vendor") || undefined,
        fabricType: paramsObj.get("fabricType") || undefined,
        category: paramsObj.get("category") || undefined,
        discount: paramsObj.get("discount") || undefined,
        collection: paramsObj.get("collection") || undefined,
      };
      const result = await listCatalogProducts(apiParams);
      setItems(result.items);
      setTotalCount(result.totalCount);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void executeSearch(searchParams);
  }, [executeSearch, searchParams]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <section className="search-page">
      <header className="screen-prose">
        <h1>{copy.title}</h1>
        <p>{copy.body}</p>
      </header>

      <div className="search-page__form-panel">
        <JsonForm
          form={searchFiltersForm}
          seedValues={seedValues}
          resetKey={`search-${resetKey}`}
          onSubmit={(values) => {
            const mapped = buildSearchParamsFromValues(values);
            const next = new URLSearchParams();
            for (const [k, v] of Object.entries(mapped)) next.set(k, v);
            if (sort !== "published_desc") next.set("sort", sort);
            next.set("page", "1");
            setSearchParams(next);
          }}
        >
          <div className="webkitfx-form-actions">
            <button type="submit" disabled={loading} aria-busy={loading}>
              {loading ? "Searching..." : "Search"}
            </button>
            {filters.length > 0 ? (
              <button
                type="button"
                className="auth-guest-btn"
                onClick={() => {
                  setSearchParams(new URLSearchParams());
                  setResetKey((k) => k + 1);
                }}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </JsonForm>
      </div>

      <div className="search-page__toolbar" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", margin: "1rem 0", flexWrap: "wrap" }}>
        <p style={{ margin: 0 }}>
          {loading ? "Searching catalogue…" : `${totalCount} ${totalCount === 1 ? "saree" : "sarees"} found`}
        </p>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
          <span>Sort by</span>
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
      </div>

      {filters.length > 0 ? (
        <ul className="search-page__active-filters" aria-label="Active filters">
          {filters.map((f) => (
            <li key={`${f.label}:${f.value}`}>
              <span>{f.label}</span>
              <strong>{f.value}</strong>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? <p className="search-page__error">{error}</p> : null}
      {!loading && !error && items.length === 0 ? (
        <p className="search-page__empty">{copy.noResults}</p>
      ) : null}

      {items.length > 0 ? (
        <>
          <ul className="browse-product-grid">
            {items.map((item) => (
              <li key={item.id} className="browse-product-grid__cell">
                <CatalogGridProductCard product={item} skin="storefront" />
              </li>
            ))}
          </ul>
          {totalPages > 1 ? (
            <nav aria-label="Search pagination" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "1rem", marginTop: "1.5rem" }}>
              <button
                type="button"
                disabled={page <= 1 || loading}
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
                disabled={page >= totalPages || loading}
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
      ) : null}
    </section>
  );
}
