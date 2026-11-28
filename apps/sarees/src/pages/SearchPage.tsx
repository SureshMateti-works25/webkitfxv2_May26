import { JsonForm } from "@webkitfxv2/react-renderer";
import { getAtPath, type FormDefinition } from "@webkitfxv2/core-engine";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import { searchFiltersForm } from "../config/forms/index.js";
import { getShell } from "../config/getShell.js";
import { listCatalogProducts, type CatalogProductCard, type ListCatalogProductsParams } from "../lib/commerceApi.js";

type ActiveFilter = { label: string; paramName: string; value: string };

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
    out.push({ label, paramName, value });
  }
  return out;
}

export function SearchPage() {
  const shell = getShell();
  const copy = shell.screens.search;
  const filterPanelId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [quickQ, setQuickQ] = useState(() => searchParams.get("q") ?? "");
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<CatalogProductCard[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const sort = searchParams.get("sort") ?? "published_desc";

  useEffect(() => {
    setQuickQ(searchParams.get("q") ?? "");
  }, [searchParams]);

  const seedValues = useMemo(() => seedValuesFromUrl(searchParams), [searchParams]);
  const filters = useMemo(() => activeFiltersFromParams(searchParams), [searchParams]);
  const advancedFilterCount = useMemo(
    () => filters.filter((f) => f.paramName !== "q").length,
    [filters]
  );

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
    <section className="search-page search-page--compact">
      <div className="search-page__top-bar">
        <div className="search-page__title-group">
          <h1 className="search-page__title">{copy.title}</h1>
          <span className="search-page__count">
            {loading ? "Searching…" : `${totalCount} ${totalCount === 1 ? "saree" : "sarees"}`}
          </span>
        </div>

        <form
          className="search-page__quick-form"
          onSubmit={(e) => {
            e.preventDefault();
            const next = new URLSearchParams(searchParams);
            const t = quickQ.trim();
            if (t) next.set("q", t);
            else next.delete("q");
            next.set("page", "1");
            setSearchParams(next);
          }}
        >
          <input
            type="search"
            className="search-page__quick-input"
            aria-label="Search sarees by name or weave"
            placeholder="Search sarees (e.g. Banarasi, Kanjeevaram, silk)…"
            value={quickQ}
            onChange={(e) => setQuickQ(e.target.value)}
          />
          <button type="submit" className="shell-btn shell-btn--primary search-page__quick-submit" disabled={loading}>
            Search
          </button>
        </form>

        <div className="search-page__controls">
          <button
            type="button"
            className={`shell-btn shell-btn--outline search-page__filter-toggle${
              filtersOpen ? " search-page__filter-toggle--open" : ""
            }`}
            aria-expanded={filtersOpen}
            aria-controls={filterPanelId}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {advancedFilterCount > 0 ? `Filters (${advancedFilterCount})` : "Filters"}
          </button>

          {filters.length > 0 ? (
            <button
              type="button"
              className="auth-guest-btn search-page__clear-btn"
              onClick={() => {
                setQuickQ("");
                setSearchParams(new URLSearchParams());
                setResetKey((k) => k + 1);
              }}
            >
              Clear
            </button>
          ) : null}

          <label className="search-page__sort-label">
            <span className="shell-brand-sr">Sort by</span>
            <select
              aria-label="Sort by"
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
      </div>

      <div id={filterPanelId} className="search-page__form-panel" hidden={!filtersOpen}>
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
            setFiltersOpen(false);
          }}
        >
          <div className="webkitfx-form-actions">
            <button type="submit" disabled={loading} aria-busy={loading}>
              {loading ? "Applying…" : "Apply filters"}
            </button>
            <button
              type="button"
              className="auth-guest-btn"
              onClick={() => setFiltersOpen(false)}
            >
              Close
            </button>
          </div>
        </JsonForm>
      </div>

      {filters.length > 0 ? (
        <ul className="search-page__active-filters" aria-label="Active filters">
          {filters.map((f) => (
            <li key={`${f.paramName}:${f.value}`}>
              <span>{f.label}:</span>
              <strong>{f.value}</strong>
              <button
                type="button"
                className="search-page__chip-remove"
                aria-label={`Remove ${f.label} filter`}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete(f.paramName);
                  next.set("page", "1");
                  if (f.paramName === "q") setQuickQ("");
                  setSearchParams(next);
                  setResetKey((k) => k + 1);
                }}
              >
                ×
              </button>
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
