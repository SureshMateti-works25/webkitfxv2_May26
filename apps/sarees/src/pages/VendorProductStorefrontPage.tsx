import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import { ProductStorefrontGallery, type ProductStorefrontWhatsappProps } from "../components/ProductStorefrontGallery.js";
import { ProductDescriptionAndSpecs } from "../components/ProductDescriptionAndSpecs.js";
import { ProductImageFullView } from "../components/ProductImageFullView.js";
import { ProductCardPrices } from "../components/ProductCardPrices.js";
import productDetailScreen from "../config/screens/product-detail.json";
import { getShell } from "../config/getShell.js";
import {
  formatCommerceApiError,
  getVendorProductStorefrontDetail,
  type CatalogProductDetail,
} from "../lib/commerceApi.js";

type ScreenConfig = {
  copy: { backLink: string; loading: string; notFound: string; trustNote: string };
  sections: string[];
};

const screen = productDetailScreen as ScreenConfig;

/** Vendor preview uses the same screen JSON as PDP but omits shopper cart. */
const vendorScreenSections = screen.sections.filter((s) => s !== "addToCart");

function categorySlugToLabel(slug: string | null | undefined): string | null {
  if (!slug?.trim()) return null;
  return slug
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function VendorProductStorefrontPage() {
  const { auth, getAccessToken } = useAuth();
  const shell = getShell();
  const { productId } = useParams<{ productId: string }>();
  const id = productId?.trim() ?? "";

  const [product, setProduct] = useState<CatalogProductDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [fullViewOpen, setFullViewOpen] = useState(false);
  const [fullViewIndex, setFullViewIndex] = useState(0);
  const [fullViewSlidesOverride, setFullViewSlidesOverride] = useState<readonly { storageKey: string }[] | null>(null);
  const [skuFocus, setSkuFocus] = useState<{ skuId: string | null; skuCode: string | null }>({
    skuId: null,
    skuCode: null,
  });

  const closeFullView = useCallback(() => {
    setFullViewOpen(false);
    setFullViewSlidesOverride(null);
  }, []);

  const defaultFullViewSlides = useMemo(() => {
    if (!product) return [];
    if (product.gallery.length > 0)
      return product.gallery
        .filter((g) => g.storageKey?.trim())
        .map((g) => {
          const facet = product.skuGalleryFacets.find((f) => f.skuId === g.skuId);
          return {
            storageKey: g.storageKey.trim(),
            skuId: g.skuId ?? null,
            skuCode: facet?.skuCode ?? null,
            role: g.role,
          };
        });
    if (product.heroStorageKey?.trim())
      return [
        {
          storageKey: product.heroStorageKey.trim(),
          skuId: null,
          skuCode: product.skuCodes[0] ?? null,
          role: "hero",
        },
      ];
    return [];
  }, [product]);

  const fullViewSlides = fullViewSlidesOverride ?? defaultFullViewSlides;

  useEffect(() => {
    setFullViewSlidesOverride(null);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const f = product.skuGalleryFacets[0];
    if (f) {
      setSkuFocus({ skuId: f.skuId, skuCode: (f.skuCode ?? "").trim() || null });
      return;
    }
    const c = product.skuCodes[0]?.trim();
    setSkuFocus({ skuId: null, skuCode: c || null });
  }, [product?.id, product]);

  const publicProductUrl = useMemo(() => {
    if (!product?.slug) return "";
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/p/${encodeURIComponent(product.slug)}`;
  }, [product]);

  const waShell = shell.storefront?.whatsapp;
  const whatsappProps = useMemo((): ProductStorefrontWhatsappProps | null => {
    if (!waShell || !product) return null;
    const skuLine =
      (skuFocus.skuCode ?? "").trim() ||
      (product.skuCodes.length ? product.skuCodes.join(" · ") : "") ||
      (skuFocus.skuId ? skuFocus.skuId.slice(0, 14) : "");
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return {
      enabled: waShell.enabled,
      phoneDigits: product.vendorWhatsappDigits?.trim() || waShell.phoneDigits,
      messageTemplate: waShell.messageTemplate,
      productTitle: product.titleDisplay,
      productUrl: publicProductUrl || (origin ? `${origin}/` : ""),
      vendorCode: product.vendorDisplayName?.trim() || product.vendorCode,
      skuLine,
    };
  }, [product, publicProductUrl, skuFocus.skuCode, skuFocus.skuId, waShell]);

  useEffect(() => {
    if (auth.status !== "signedIn" || auth.role !== "vendor") return;
    if (!id) {
      setProduct(null);
      return;
    }
    const token = getAccessToken();
    if (!token) return;
    let cancelled = false;
    (async () => {
      setError(null);
      try {
        const detail = await getVendorProductStorefrontDetail(token, id);
        if (cancelled) return;
        setProduct(detail);
      } catch (e) {
        if (!cancelled) setError(formatCommerceApiError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, getAccessToken, id]);

  if (auth.status !== "signedIn") {
    return <Navigate to="/login" replace />;
  }
  if (auth.role !== "vendor") {
    return <Navigate to="/" replace />;
  }

  if (!id) {
    return (
      <div className="pdp-page">
        <p>Invalid product.</p>
        <Link to="/vendor/products">My products</Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pdp-page">
        <p className="pdp-page__error" role="alert">
          {error}
        </p>
        <Link to="/vendor/products">My products</Link>
      </div>
    );
  }

  if (product === undefined) {
    return (
      <div className="pdp-page">
        <p className="pdp-page__loading">{screen.copy.loading}</p>
      </div>
    );
  }

  if (product === null) {
    return (
      <div className="pdp-page">
        <p className="pdp-page__error">{screen.copy.notFound}</p>
        <Link to="/vendor/products">My products</Link>
      </div>
    );
  }

  const showGallery = vendorScreenSections.includes("gallery");
  const categoryLabel = categorySlugToLabel(product.primaryCategorySlug);
  const vendorName = product.vendorDisplayName?.trim() || null;

  return (
    <article className="pdp-page pdp-page--storefront">
      <div className="pdp-page__toolbar">
        <Link to="/vendor/products" className="pdp-page__back">
          ← My products
        </Link>
        <Link to={`/vendor/products/${encodeURIComponent(id)}`} className="pdp-page__edit-link">
          Edit product
        </Link>
      </div>
      <div className="pdp-page__layout pdp-page__layout--storefront">
        {showGallery ? (
          <div className="pdp-page__visual">
            <ProductStorefrontGallery
              product={product}
              imageIndicators={product.imageIndicators}
              title={product.titleDisplay}
              onSkuSelectionChange={setSkuFocus}
              whatsapp={whatsappProps}
              onRequestFullView={(i, slides) => {
                if (slides && slides.length > 0) setFullViewSlidesOverride(slides);
                else setFullViewSlidesOverride(null);
                setFullViewIndex(i);
                setFullViewOpen(true);
              }}
            />
          </div>
        ) : null}
        <div className="pdp-page__copy pdp-page__copy--storefront">
          {vendorScreenSections.includes("title") ? (
            <h1 className="pdp-page__title pdp-page__title--hero">{product.titleDisplay}</h1>
          ) : null}
          {vendorName || product.vendorCode?.trim() ? (
            <p className="pdp-page__vendor-name">
              <Link
                to={`/boutique/${encodeURIComponent((product.vendorCode ?? vendorName ?? "").trim())}`}
                className="pdp-page__vendor-link"
              >
                <span>{vendorName || product.vendorCode?.trim()}</span>
                <span className="pdp-page__vendor-link-cta">View boutique →</span>
              </Link>
            </p>
          ) : null}
          {vendorScreenSections.includes("prices") ? (
            <ProductCardPrices
              variant="detail"
              className="pdp-page__prices"
              minPriceMinor={product.minPriceMinor}
              currency={product.currency}
              listPriceMinor={product.listPriceMinor}
              offerPriceMinor={product.offerPriceMinor}
              offerType={product.offerType}
              offerCardText={product.offerCardText}
            />
          ) : null}
          <div className="pdp-page__meta-section">
            <details className="pdp-codes-accordion">
              <summary className="pdp-codes-accordion__summary">
                <span className="pdp-codes-accordion__badge">Product & SKU Codes</span>
                <span className="pdp-codes-accordion__val">
                  {((skuFocus.skuCode ?? "").trim() || (product.skuCodes[0] ?? "").trim()) || product.vendorCode || "Details"}
                </span>
                <span className="pdp-codes-accordion__arrow" aria-hidden="true">▾</span>
              </summary>
              <div className="pdp-codes-accordion__body">
                {product.vendorCode?.trim() ? (
                  <div className="pdp-page__meta-row">
                    <dt>Vendor code</dt>
                    <dd>{product.vendorCode.trim()}</dd>
                  </div>
                ) : null}
                {((skuFocus.skuCode ?? "").trim() || (product.skuCodes[0] ?? "").trim()) ? (
                  <div className="pdp-page__meta-row">
                    <dt>SKU</dt>
                    <dd>{(skuFocus.skuCode ?? "").trim() || (product.skuCodes[0] ?? "").trim()}</dd>
                  </div>
                ) : null}
              </div>
            </details>
            {categoryLabel ? (
              <dl className="pdp-page__meta-block">
                <div className="pdp-page__meta-row">
                  <dt>Category</dt>
                  <dd>{categoryLabel}</dd>
                </div>
              </dl>
            ) : null}
          </div>
          <ProductDescriptionAndSpecs product={product} />
          <p className="pdp-page__note">{screen.copy.trustNote}</p>
        </div>
      </div>
      <ProductImageFullView
        open={fullViewOpen && fullViewSlides.length > 0}
        onClose={closeFullView}
        slides={fullViewSlides}
        startIndex={fullViewIndex}
        title={product.titleDisplay}
        minPriceMinor={product.minPriceMinor}
        currency={product.currency}
        listPriceMinor={product.listPriceMinor}
        offerPriceMinor={product.offerPriceMinor}
        offerType={product.offerType}
        offerCardText={product.offerCardText}
        vendorCode={product.vendorCode}
        skuCodes={product.skuCodes}
        activeSkuCode={(skuFocus.skuCode ?? "").trim() || (product.skuCodes[0] ?? "").trim() || null}
        whatsapp={whatsappProps}
      />
    </article>
  );
}
