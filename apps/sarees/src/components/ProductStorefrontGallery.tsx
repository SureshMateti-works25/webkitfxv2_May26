import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogThumbnail } from "./CatalogThumbnail.js";
import { ProductImageOverlays } from "./ProductImageOverlays.js";
import { WhatsAppFab } from "./WhatsAppFab.js";
import {
  isVideoMedia,
  type CatalogProductDetail,
  type CatalogProductGalleryImage,
  type ProductImageIndicator,
  type SkuGalleryFacet,
} from "../lib/commerceApi.js";

export type StorefrontGallerySkuDetail = { skuId: string | null; skuCode: string | null; storageKey?: string | null };

export type ProductStorefrontWhatsappProps = {
  enabled: boolean;
  phoneDigits: string;
  messageTemplate: string;
  productTitle: string;
  productUrl: string;
  vendorCode: string | null;
  skuLine: string;
} | null;

export type ProductStorefrontGallerySlide = {
  storageKey: string;
  skuId?: string | null;
  skuCode?: string | null;
  role?: string | null;
  mimeType?: string | null;
};

export type ProductStorefrontGalleryProps = {
  product: CatalogProductDetail;
  imageIndicators: ProductImageIndicator[] | null | undefined;
  title: string;
  /** Optional second arg: lightbox uses only these slides (e.g. current SKU angles or all slides). */
  onRequestFullView: (startIndex: number, slidesForLightbox?: readonly ProductStorefrontGallerySlide[]) => void;
  /** Fired when the visible colour / SKU context changes (matrix, legacy slide `skuId`, or single-SKU hint). */
  onSkuSelectionChange?: (detail: StorefrontGallerySkuDetail) => void;
  /** Shell-driven WhatsApp deep link; FAB sits on the main image frame when enabled. */
  whatsapp?: ProductStorefrontWhatsappProps;
};

function isColorRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  return r === "color" || r === "colour" || r === "swatch";
}

function useSkuMatrixMode(product: CatalogProductDetail) {
  return useMemo(() => {
    const facets = product.skuGalleryFacets ?? [];
    const hasSkuMedia = product.gallery.some((g) => (g.skuId ?? "").trim().length > 0);
    const active = facets.length > 0 && hasSkuMedia;
    return { active, facets };
  }, [product.gallery, product.skuGalleryFacets]);
}

function useAnglesAndColors(product: CatalogProductDetail) {
  return useMemo(() => {
    const angleFromApi = (product.angleImages ?? []).filter((x) => x.storageKey?.trim());
    const colorFromApi = (product.colorImages ?? []).filter((x) => x.storageKey?.trim());
    const gallery = (product.gallery ?? []).filter((x) => x.storageKey?.trim());

    if (angleFromApi.length > 0 || colorFromApi.length > 0) {
      let angles = angleFromApi;
      let colors = colorFromApi;
      if (angles.length === 0 && colors.length > 0) {
        angles = colors;
        colors = [];
      }
      return { angles, colors };
    }

    const colors = gallery.filter((x) => isColorRole(x.role));
    const angles = gallery.filter((x) => !isColorRole(x.role));
    if (angles.length === 0 && colors.length > 0)
      return { angles: colors, colors: [] as CatalogProductGalleryImage[] };
    return { angles, colors };
  }, [product.angleImages, product.colorImages, product.gallery]);
}

function ThumbnailRail(props: {
  label?: string;
  items: CatalogProductGalleryImage[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onStep?: (delta: number) => void;
  prevAriaLabel?: string;
  nextAriaLabel?: string;
  variant: "angle" | "color";
  getItemAriaLabel?: (index: number) => string | undefined;
}) {
  const {
    label,
    items,
    activeIndex,
    onSelect,
    onStep,
    prevAriaLabel,
    nextAriaLabel,
    variant,
    getItemAriaLabel,
  } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    const maxLeft = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft;
    setCanScrollPrev(left > 2);
    setCanScrollNext(maxLeft - left > 2);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => updateScrollButtons();
    const onResize = () => updateScrollButtons();
    updateScrollButtons();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [items.length, updateScrollButtons]);

  useEffect(() => {
    if (activeIndex < 0) return;
    const container = scrollRef.current;
    const thumb = thumbRefs.current[activeIndex];
    if (!container || !thumb) return;
    const targetLeft = thumb.offsetLeft - container.clientWidth / 2 + thumb.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [activeIndex]);

  const scrollBy = useCallback((dx: number) => {
    scrollRef.current?.scrollBy({ left: dx, behavior: "smooth" });
  }, []);

  if (items.length === 0) return null;

  const labelText = label?.trim() ?? "";
  const hasStepNav = Boolean(onStep) && items.length > 1;
  const showPrev = hasStepNav || canScrollPrev;
  const showNext = hasStepNav || canScrollNext;

  return (
    <div className={`pdp-storefront-rail pdp-storefront-rail--${variant}`}>
      {labelText ? <p className="pdp-storefront-rail__label">{labelText}</p> : null}
      <div className="pdp-storefront-rail__row">
        {showPrev ? (
          <button
            type="button"
            className="pdp-storefront-rail__nav"
            aria-label={prevAriaLabel ?? (onStep ? `Previous ${variant}` : "Scroll thumbnails left")}
            onClick={() => (onStep ? onStep(-1) : scrollBy(-140))}
          >
            ‹
          </button>
        ) : null}
        <div ref={scrollRef} className="pdp-storefront-rail__scroll" role="list">
          {items.map((img, i) => (
            <button
              key={`${variant}-${img.storageKey}-${img.role}-${i}`}
              ref={(el) => {
                thumbRefs.current[i] = el;
              }}
              type="button"
              role="listitem"
              className={
                "pdp-storefront-rail__thumb" +
                (activeIndex >= 0 && i === activeIndex ? " pdp-storefront-rail__thumb--active" : "")
              }
              aria-current={activeIndex >= 0 && i === activeIndex ? "true" : undefined}
              aria-label={getItemAriaLabel?.(i) ?? `${variant === "angle" ? "View" : "Colour"} ${i + 1}`}
              onClick={() => onSelect(i)}
            >
              <CatalogThumbnail
                storageKey={img.storageKey}
                mimeType={img.mimeType}
                alt=""
                mediaClassName="pdp-storefront-rail__media"
              />
            </button>
          ))}
        </div>
        {showNext ? (
          <button
            type="button"
            className="pdp-storefront-rail__nav"
            aria-label={nextAriaLabel ?? (onStep ? `Next ${variant}` : "Scroll thumbnails right")}
            onClick={() => (onStep ? onStep(1) : scrollBy(140))}
          >
            ›
          </button>
        ) : null}
      </div>
    </div>
  );
}

function MainFrameColorNav({
  currentIndex,
  total,
  onStepColor,
}: {
  currentIndex: number;
  total: number;
  onStepColor: (delta: number) => void;
}) {
  if (total <= 1) return null;
  const displayIdx = currentIndex >= 0 ? currentIndex + 1 : 1;
  return (
    <div className="product-storefront-gallery__color-nav" role="group" aria-label="Switch colour">
      <button
        type="button"
        className="product-storefront-gallery__color-btn"
        aria-label="Previous colour"
        title="Previous colour (Up arrow)"
        onClick={(e) => {
          e.stopPropagation();
          onStepColor(-1);
        }}
      >
        ▲
      </button>
      <span className="product-storefront-gallery__color-count" aria-live="polite">
        {displayIdx}/{total}
      </span>
      <button
        type="button"
        className="product-storefront-gallery__color-btn"
        aria-label="Next colour"
        title="Next colour (Down arrow)"
        onClick={(e) => {
          e.stopPropagation();
          onStepColor(1);
        }}
      >
        ▼
      </button>
    </div>
  );
}

function SkuMatrixProductGallery({
  product,
  facets,
  imageIndicators,
  title,
  onRequestFullView,
  onSkuSelectionChange,
  whatsapp,
}: {
  product: CatalogProductDetail;
  facets: SkuGalleryFacet[];
  imageIndicators: ProductImageIndicator[] | null | undefined;
  title: string;
  onRequestFullView: (startIndex: number, slidesForLightbox?: readonly ProductStorefrontGallerySlide[]) => void;
  onSkuSelectionChange?: (detail: StorefrontGallerySkuDetail) => void;
  whatsapp?: ProductStorefrontWhatsappProps;
}) {
  const facetKey = facets.map((f) => f.skuId).join("|");
  const [selectedSkuId, setSelectedSkuId] = useState(facets[0]?.skuId ?? "");
  const [angleIdx, setAngleIdx] = useState(0);
  const [viewMode, setViewMode] = useState<"standard" | "accordion">("standard");
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [codesExpanded, setCodesExpanded] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 35 });

  useEffect(() => {
    setIsZoomed(false);
  }, [selectedSkuId, angleIdx, product.id]);

  useEffect(() => {
    const first = facets[0]?.skuId ?? "";
    setSelectedSkuId(first);
    setAngleIdx(0);
  }, [product.id, facetKey, facets]);

  useEffect(() => {
    setAngleIdx(0);
  }, [selectedSkuId]);

  const anglesForSku = useMemo(() => {
    const g = product.gallery.filter((x) => x.storageKey?.trim());
    const nonColor = g.filter((img) => !isColorRole(img.role));
    const forSku = nonColor.filter((img) => {
      const sid = (img.skuId ?? "").trim();
      return sid.length === 0 || sid === selectedSkuId;
    });
    if (forSku.length > 0) return forSku;
    return g.filter((img) => {
      if (!isColorRole(img.role)) return false;
      const sid = (img.skuId ?? "").trim();
      return sid === selectedSkuId;
    });
  }, [product.gallery, selectedSkuId]);

  const safeAngleIdx = anglesForSku.length > 0 ? Math.min(angleIdx, anglesForSku.length - 1) : 0;
  const mainSlide = anglesForSku[safeAngleIdx];

  const colorRailItems: CatalogProductGalleryImage[] = useMemo(() => {
    return facets.map((f, i) => {
      const sw = (f.swatchStorageKey ?? "").trim();
      const slide =
        product.gallery.find(
          (g) => g.skuId === f.skuId && g.storageKey === sw && isColorRole(g.role)
        ) ??
        product.gallery.find((g) => g.skuId === f.skuId && isColorRole(g.role)) ??
        product.gallery.find((g) => g.skuId === f.skuId && !isColorRole(g.role)) ??
        product.gallery.find((g) => g.skuId === f.skuId);
      const storageKey = sw || slide?.storageKey?.trim() || "";
      return { storageKey, role: "swatch", sortOrder: i, skuId: f.skuId };
    });
  }, [facets, product.gallery]);

  const selectedFacetIndex = facets.findIndex((f) => f.skuId === selectedSkuId);
  const bottomActive = selectedFacetIndex >= 0 ? selectedFacetIndex : 0;

  // Complete list of all images across all colors/angles for fullscreen lightbox
  const allGallerySlides: ProductStorefrontGallerySlide[] = useMemo(() => {
    const g = product.gallery.filter((x) => x.storageKey?.trim());
    if (g.length > 0) {
      return g.map((item) => {
        const facet = facets.find((f) => f.skuId === item.skuId);
        return {
          storageKey: item.storageKey.trim(),
          skuId: item.skuId ?? null,
          skuCode: facet?.skuCode ?? null,
          role: item.role,
        };
      });
    }
    return colorRailItems.map((item) => {
      const facet = facets.find((f) => f.skuId === item.skuId);
      return {
        storageKey: item.storageKey.trim(),
        skuId: item.skuId ?? null,
        skuCode: facet?.skuCode ?? null,
        role: item.role,
      };
    });
  }, [facets, colorRailItems, product.gallery]);

  // Slices for interactive Image Accordion Mode
  const accordionSlices = useMemo(() => {
    return facets.map((f, i) => {
      const item = colorRailItems[i];
      const rawCode = (f.skuCode ?? "").trim();
      const match = rawCode.match(/SKU-[^-]+-([^-]+)-\d+/i);
      const label = match ? match[1] : (rawCode || `Shade ${i + 1}`);
      return {
        id: f.skuId,
        skuCode: rawCode,
        storageKey: item?.storageKey || f.swatchStorageKey || "",
        label,
      };
    }).filter((s) => s.storageKey.length > 0);
  }, [facets, colorRailItems]);

  const goMain = useCallback(
    (delta: number) => {
      if (anglesForSku.length === 0) return;
      setAngleIdx((i) => (i + delta + anglesForSku.length) % anglesForSku.length);
    },
    [anglesForSku.length]
  );

  const goColor = useCallback(
    (delta: number) => {
      if (facets.length <= 1) return;
      setSelectedSkuId((prevId) => {
        const cur = facets.findIndex((f) => f.skuId === prevId);
        const validCur = cur >= 0 ? cur : 0;
        const next = (validCur + delta + facets.length) % facets.length;
        return facets[next]?.skuId ?? prevId;
      });
    },
    [facets]
  );

  const canNavigate = anglesForSku.length > 1 || facets.length > 1;

  const stepImage = useCallback(
    (delta: number) => {
      if (anglesForSku.length > 1) {
        if (delta > 0) {
          if (angleIdx < anglesForSku.length - 1) {
            setAngleIdx((i) => i + 1);
          } else if (facets.length > 1) {
            goColor(1);
            setAngleIdx(0);
          } else {
            setAngleIdx(0);
          }
        } else {
          if (angleIdx > 0) {
            setAngleIdx((i) => i - 1);
          } else if (facets.length > 1) {
            goColor(-1);
            setAngleIdx(0);
          } else {
            setAngleIdx(anglesForSku.length - 1);
          }
        }
      } else if (facets.length > 1) {
        goColor(delta);
      }
    },
    [angleIdx, anglesForSku.length, facets.length, goColor]
  );

  // Timely auto runner effect (smooth progression every 3.5s)
  useEffect(() => {
    if (!isPlaying) {
      setProgress(0);
      return;
    }
    const intervalMs = 3500;
    const tickMs = 50;
    let elapsed = 0;
    const interval = setInterval(() => {
      elapsed += tickMs;
      setProgress(Math.min(100, (elapsed / intervalMs) * 100));
      if (elapsed >= intervalMs) {
        elapsed = 0;
        setProgress(0);
        stepImage(1);
      }
    }, tickMs);
    return () => clearInterval(interval);
  }, [isPlaying, stepImage]);

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchStartY.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current == null || touchStartY.current == null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartY.current;
    const dx = endX - touchStartX.current;
    const dy = endY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) {
        stepImage(1);
      } else {
        stepImage(-1);
      }
    }
  };

  const selectedSkuCode = facets.find((f) => f.skuId === selectedSkuId)?.skuCode ?? "";

  useEffect(() => {
    onSkuSelectionChange?.({
      skuId: selectedSkuId.trim() || null,
      skuCode: selectedSkuCode?.trim() || null,
      storageKey: mainSlide?.storageKey?.trim() || null,
    });
  }, [mainSlide?.storageKey, onSkuSelectionChange, selectedSkuCode, selectedSkuId]);

  const openFullViewCurrent = useCallback(() => {
    const curStorageKey = mainSlide?.storageKey?.trim();
    const idx = allGallerySlides.findIndex((s) => s.storageKey === curStorageKey);
    onRequestFullView(idx >= 0 ? idx : 0, allGallerySlides);
  }, [allGallerySlides, mainSlide?.storageKey, onRequestFullView]);

  if (!mainSlide?.storageKey && accordionSlices.length === 0) {
    return (
      <div className="product-storefront-gallery product-storefront-gallery--empty">
        <div className="product-storefront-gallery__frame" />
      </div>
    );
  }

  const vendorLine = product.vendorCode?.trim() ?? "";
  const skuText =
    selectedSkuCode?.trim() ||
    (product.skuCodes?.length ? product.skuCodes.filter((c) => c.trim()).join(" · ") : "");
  const showTopRail = anglesForSku.length > 1;

  return (
    <div className="product-storefront-gallery">
      {/* Gallery Mode Switcher & Timely Auto-Runner Toolbar */}
      <div className="product-storefront-gallery__toolbar" role="toolbar" aria-label="Gallery tools">
        <div className="product-storefront-gallery__mode-switch" role="group" aria-label="View mode">
          <button
            type="button"
            className={`product-storefront-gallery__mode-btn ${viewMode === "standard" ? "is-active" : ""}`}
            onClick={() => setViewMode("standard")}
            title="Standard Gallery View"
            aria-pressed={viewMode === "standard"}
          >
            ☲ Standard
          </button>
          {accordionSlices.length > 1 ? (
            <button
              type="button"
              className={`product-storefront-gallery__mode-btn ${viewMode === "accordion" ? "is-active" : ""}`}
              onClick={() => setViewMode("accordion")}
              title="Interactive Image Accordion View"
              aria-pressed={viewMode === "accordion"}
            >
              ☱ Accordion
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className={`product-storefront-gallery__runner-btn ${isPlaying ? "is-running" : ""}`}
          onClick={() => setIsPlaying((p) => !p)}
          title={isPlaying ? "Pause timely slide runner" : "Run slides in timely fashion (3.5s)"}
          aria-label={isPlaying ? "Pause timely slide runner" : "Run slides in timely fashion (3.5s)"}
        >
          {isPlaying ? "⏸ Pause" : "▶ Auto Play"}
        </button>
      </div>

      {viewMode === "accordion" && accordionSlices.length > 1 ? (
        /* Interactive Image Accordion View */
        <div className="product-storefront-accordion-wrap">
          <div className="product-storefront-accordion" role="region" aria-label="Saree colour accordion">
            {accordionSlices.map((slice, idx) => {
              const isActive = idx === bottomActive;
              return (
                <div
                  key={slice.id + idx}
                  className={`product-storefront-accordion__slice ${isActive ? "is-active" : ""}`}
                  onClick={() => {
                    const f = facets[idx];
                    if (f) setSelectedSkuId(f.skuId);
                  }}
                  onMouseEnter={() => {
                    if (!isPlaying) {
                      const f = facets[idx];
                      if (f) setSelectedSkuId(f.skuId);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${slice.label} saree shade`}
                >
                  <CatalogThumbnail
                    storageKey={slice.storageKey}
                    alt={slice.label}
                    mediaClassName="product-storefront-accordion__media"
                  />
                  <div className="product-storefront-accordion__overlay">
                    <div className="product-storefront-accordion__tag">
                      <span className="product-storefront-accordion__dot" />
                      <span className="product-storefront-accordion__label">{slice.label}</span>
                    </div>
                    {isActive ? (
                      <button
                        type="button"
                        className="product-storefront-accordion__fullview-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestFullView(idx, allGallerySlides);
                        }}
                        aria-label="View full screen"
                      >
                        Full screen
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          {isPlaying ? (
            <div className="product-storefront-gallery__progress" aria-hidden="true">
              <div className="product-storefront-gallery__progress-bar" style={{ width: `${progress}%` }} />
            </div>
          ) : null}
        </div>
      ) : (
        /* Standard Gallery View */
        <>
          {showTopRail ? (
            <ThumbnailRail
              variant="angle"
              items={anglesForSku}
              activeIndex={safeAngleIdx}
              onSelect={(i) => setAngleIdx(i)}
              onStep={anglesForSku.length > 1 ? goMain : undefined}
              prevAriaLabel="Previous angle"
              nextAriaLabel="Next angle"
              getItemAriaLabel={(i) => {
                const r = anglesForSku[i]?.role?.trim();
                return r ? `View ${r} (${i + 1} of ${anglesForSku.length})` : `View ${i + 1} of ${anglesForSku.length}`;
              }}
            />
          ) : null}

          <div
            className={`product-storefront-gallery__frame${isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? " product-storefront-gallery__frame--video" : ""}`}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="product-storefront-gallery__top-actions">
              {!isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? (
                <button
                  type="button"
                  className={`product-storefront-gallery__expand${isZoomed ? " is-active" : ""}`}
                  aria-pressed={isZoomed}
                  aria-label={isZoomed ? "Switch to normal image view" : "Zoom in on saree image"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsZoomed((z) => !z);
                    setZoomOrigin({ x: 50, y: 35 });
                  }}
                >
                  {isZoomed ? "Normal" : "Zoom"}
                </button>
              ) : null}
              <button
                type="button"
                className="product-storefront-gallery__expand"
                aria-label="View product photos full screen"
                onClick={(e) => {
                  e.stopPropagation();
                  openFullViewCurrent();
                }}
              >
                Full screen
              </button>
            </div>
            {canNavigate ? (
              <button
                type="button"
                className="product-storefront-gallery__nav product-storefront-gallery__nav--prev"
                onClick={(e) => {
                  e.stopPropagation();
                  stepImage(-1);
                }}
                aria-label="Previous image"
                title="Previous image (Left arrow)"
              >
                ‹
              </button>
            ) : null}
            {canNavigate ? (
              <button
                type="button"
                className="product-storefront-gallery__nav product-storefront-gallery__nav--next"
                onClick={(e) => {
                  e.stopPropagation();
                  stepImage(1);
                }}
                aria-label="Next image"
                title="Next image (Right arrow)"
              >
                ›
              </button>
            ) : null}
            <MainFrameColorNav
              currentIndex={bottomActive}
              total={facets.length}
              onStepColor={goColor}
            />
            <div
              className={`product-storefront-gallery__hit${isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? "" : isZoomed ? " product-storefront-gallery__hit--zoomed" : " product-storefront-gallery__hit--zoomable"}`}
              onMouseMove={(e) => {
                if (!isZoomed || isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType)) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                setZoomOrigin({ x, y });
              }}
              onClick={() => {
                if (!isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType)) {
                  if (isZoomed) setIsZoomed(false);
                  else openFullViewCurrent();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" && canNavigate) {
                  e.preventDefault();
                  stepImage(-1);
                  return;
                }
                if (e.key === "ArrowRight" && canNavigate) {
                  e.preventDefault();
                  stepImage(1);
                  return;
                }
                if (e.key === "ArrowUp" && facets.length > 1) {
                  e.preventDefault();
                  goColor(-1);
                  return;
                }
                if (e.key === "ArrowDown" && facets.length > 1) {
                  e.preventDefault();
                  goColor(1);
                  return;
                }
                if ((e.key === "Enter" || e.key === " ") && !isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType)) {
                  e.preventDefault();
                  openFullViewCurrent();
                }
              }}
              role={isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? undefined : "button"}
              tabIndex={isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? undefined : 0}
              aria-label={isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType) ? undefined : "Open full screen gallery"}
            >
              <CatalogThumbnail
                key={(mainSlide?.storageKey ?? "") + String(safeAngleIdx) + selectedSkuId}
                storageKey={mainSlide?.storageKey ?? ""}
                mimeType={mainSlide?.mimeType}
                mode="stage"
                zoomed={isZoomed && !isVideoMedia(mainSlide?.storageKey, mainSlide?.mimeType)}
                zoomOrigin={zoomOrigin}
                alt={title}
                mediaClassName="product-storefront-gallery__media"
                priority="high"
              />
            </div>
            <ProductImageOverlays indicators={imageIndicators} variant="detail" />
            {whatsapp && whatsapp.enabled && whatsapp.phoneDigits.replace(/\D/g, "").length > 0 ? (
              <WhatsAppFab
                className="product-storefront-gallery__whatsapp"
                phoneDigits={whatsapp.phoneDigits}
                messageTemplate={whatsapp.messageTemplate}
                vars={{
                  title: whatsapp.productTitle,
                  url: whatsapp.productUrl,
                  vendor: whatsapp.vendorCode?.trim() ?? "",
                  sku: whatsapp.skuLine,
                }}
              />
            ) : null}
            {vendorLine || skuText ? (
              <div className="product-storefront-gallery__codes" aria-label="Product codes">
                <button
                  type="button"
                  className="product-storefront-gallery__codes-toggle"
                  onClick={() => setCodesExpanded((c) => !c)}
                  aria-label={codesExpanded ? "Collapse codes" : "Expand codes"}
                  title={codesExpanded ? "Collapse codes" : "Expand codes"}
                >
                  <span className="product-storefront-gallery__codes-tag">
                    ℹ {codesExpanded ? "Codes" : (skuText ? `SKU: ${skuText}` : "Codes")}
                  </span>
                  <span className="product-storefront-gallery__codes-arrow">{codesExpanded ? "▲" : "▼"}</span>
                </button>
                {codesExpanded ? (
                  <div className="product-storefront-gallery__codes-tray">
                    {vendorLine ? (
                      <span className="product-storefront-gallery__code" title={vendorLine}>
                        Vendor: {vendorLine.length > 22 ? `${vendorLine.slice(0, 20)}…` : vendorLine}
                      </span>
                    ) : null}
                    {skuText ? (
                      <span className="product-storefront-gallery__code" title={skuText}>
                        SKU: {skuText.length > 28 ? `${skuText.slice(0, 26)}…` : skuText}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {isPlaying ? (
              <div className="product-storefront-gallery__progress" aria-hidden="true">
                <div className="product-storefront-gallery__progress-bar" style={{ width: `${progress}%` }} />
              </div>
            ) : null}
          </div>

          {facets.length > 0 ? (
            <ThumbnailRail
              label="Colours"
              variant="color"
              items={colorRailItems}
              activeIndex={bottomActive}
              onSelect={(j) => {
                const f = facets[j];
                if (f) setSelectedSkuId(f.skuId);
              }}
              onStep={goColor}
              prevAriaLabel="Previous colour"
              nextAriaLabel="Next colour"
              getItemAriaLabel={(i) => {
                const code = facets[i]?.skuCode ?? "";
                return code ? `Show photos for ${code}` : `Colour option ${i + 1}`;
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function LegacyProductStorefrontGallery({
  product,
  imageIndicators,
  title,
  onRequestFullView,
  onSkuSelectionChange,
  whatsapp,
}: {
  product: CatalogProductDetail;
  imageIndicators: ProductImageIndicator[] | null | undefined;
  title: string;
  onRequestFullView: (startIndex: number, slidesForLightbox?: readonly ProductStorefrontGallerySlide[]) => void;
  onSkuSelectionChange?: (detail: StorefrontGallerySkuDetail) => void;
  whatsapp?: ProductStorefrontWhatsappProps;
}) {
  const { angles, colors } = useAnglesAndColors(product);
  const unified = useMemo(() => [...angles, ...colors], [angles, colors]);

  const [mainIdx, setMainIdx] = useState(0);
  const [codesExpanded, setCodesExpanded] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 35 });

  useEffect(() => {
    setIsZoomed(false);
  }, [mainIdx, product.id]);
  useEffect(() => {
    setMainIdx(0);
  }, [product.id]);

  const safeIdx = unified.length > 0 ? Math.min(mainIdx, unified.length - 1) : 0;
  const mainSlide = unified[safeIdx];

  const galleryOrdered = useMemo(() => {
    const g = product.gallery?.filter((x) => x.storageKey?.trim()) ?? [];
    if (g.length > 0) return g;
    return unified;
  }, [product.gallery, unified]);

  const fullViewGalleryIndex = useMemo(() => {
    if (!mainSlide?.storageKey) return 0;
    const i = galleryOrdered.findIndex(
      (x) => x.storageKey === mainSlide.storageKey && x.role === mainSlide.role
    );
    return i >= 0 ? i : safeIdx;
  }, [galleryOrdered, mainSlide, safeIdx]);

  const topActive = safeIdx < angles.length ? safeIdx : -1;
  const bottomActive = safeIdx >= angles.length ? safeIdx - angles.length : -1;

  const goAngle = useCallback(
    (delta: number) => {
      if (angles.length <= 1) return;
      const cur = topActive >= 0 ? topActive : 0;
      setMainIdx((cur + delta + angles.length) % angles.length);
    },
    [angles.length, topActive]
  );

  const goLegacyColor = useCallback(
    (delta: number) => {
      if (colors.length <= 1) return;
      const cur = bottomActive >= 0 ? bottomActive : 0;
      const next = (cur + delta + colors.length) % colors.length;
      setMainIdx(angles.length + next);
    },
    [angles.length, bottomActive, colors.length]
  );

  const canNavigateLegacy = unified.length > 1;

  const stepLegacyImage = useCallback(
    (delta: number) => {
      if (unified.length <= 1) return;
      setMainIdx((i) => (i + delta + unified.length) % unified.length);
    },
    [unified.length]
  );

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchStartY.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current == null || touchStartY.current == null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartY.current;
    const dx = endX - touchStartX.current;
    const dy = endY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) {
        stepLegacyImage(1);
      } else {
        stepLegacyImage(-1);
      }
    }
  };

  const legacySkuDetail = useMemo((): StorefrontGallerySkuDetail => {
    const sk = mainSlide?.storageKey?.trim() || null;
    const sid = (mainSlide?.skuId ?? "").trim();
    if (sid) {
      const facet = (product.skuGalleryFacets ?? []).find((f) => f.skuId === sid);
      return {
        skuId: sid,
        skuCode: facet?.skuCode?.trim() || null,
        storageKey: sk,
      };
    }
    const codes = (product.skuCodes ?? []).map((c) => c.trim()).filter(Boolean);
    if (codes.length === 1) return { skuId: null, skuCode: codes[0]!, storageKey: sk };
    return { skuId: null, skuCode: null, storageKey: sk };
  }, [mainSlide?.skuId, mainSlide?.storageKey, product.skuCodes, product.skuGalleryFacets]);

  useEffect(() => {
    onSkuSelectionChange?.(legacySkuDetail);
  }, [legacySkuDetail, onSkuSelectionChange]);

  if (!mainSlide?.storageKey) {
    return (
      <div className="product-storefront-gallery product-storefront-gallery--empty">
        <div className="product-storefront-gallery__frame" />
      </div>
    );
  }

  const vendorLine = product.vendorCode?.trim() ?? "";
  const skuLine = product.skuCodes?.length ? product.skuCodes.join(" · ") : "";

  return (
    <div className="product-storefront-gallery">
      {angles.length > 0 && (angles.length > 1 || colors.length > 0) ? (
        <ThumbnailRail
          variant="angle"
          items={angles}
          activeIndex={topActive}
          onSelect={(i) => setMainIdx(i)}
          onStep={angles.length > 1 ? goAngle : undefined}
          prevAriaLabel="Previous angle"
          nextAriaLabel="Next angle"
        />
      ) : null}

      <div
        className={`product-storefront-gallery__frame${isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? " product-storefront-gallery__frame--video" : ""}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="product-storefront-gallery__top-actions">
          {!isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? (
            <button
              type="button"
              className={`product-storefront-gallery__expand${isZoomed ? " is-active" : ""}`}
              aria-pressed={isZoomed}
              aria-label={isZoomed ? "Switch to normal image view" : "Zoom in on saree image"}
              onClick={(e) => {
                e.stopPropagation();
                setIsZoomed((z) => !z);
                setZoomOrigin({ x: 50, y: 35 });
              }}
            >
              {isZoomed ? "Normal" : "Zoom"}
            </button>
          ) : null}
          <button
            type="button"
            className="product-storefront-gallery__expand"
            aria-label="View product photos full screen"
            onClick={(e) => {
              e.stopPropagation();
              onRequestFullView(fullViewGalleryIndex);
            }}
          >
            Full screen
          </button>
        </div>
        {canNavigateLegacy ? (
          <button
            type="button"
            className="product-storefront-gallery__nav product-storefront-gallery__nav--prev"
            onClick={(e) => {
              e.stopPropagation();
              stepLegacyImage(-1);
            }}
            aria-label="Previous image"
            title="Previous image (Left arrow)"
          >
            ‹
          </button>
        ) : null}
        {canNavigateLegacy ? (
          <button
            type="button"
            className="product-storefront-gallery__nav product-storefront-gallery__nav--next"
            onClick={(e) => {
              e.stopPropagation();
              stepLegacyImage(1);
            }}
            aria-label="Next image"
            title="Next image (Right arrow)"
          >
            ›
          </button>
        ) : null}
        <MainFrameColorNav
          currentIndex={bottomActive}
          total={colors.length}
          onStepColor={goLegacyColor}
        />
        <div
          className={`product-storefront-gallery__hit${isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? "" : isZoomed ? " product-storefront-gallery__hit--zoomed" : " product-storefront-gallery__hit--zoomable"}`}
          onMouseMove={(e) => {
            if (!isZoomed || isVideoMedia(mainSlide.storageKey, mainSlide.mimeType)) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
            const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
            setZoomOrigin({ x, y });
          }}
          onClick={() => {
            if (!isVideoMedia(mainSlide.storageKey, mainSlide.mimeType)) {
              if (isZoomed) setIsZoomed(false);
              else onRequestFullView(fullViewGalleryIndex);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" && canNavigateLegacy) {
              e.preventDefault();
              stepLegacyImage(-1);
              return;
            }
            if (e.key === "ArrowRight" && canNavigateLegacy) {
              e.preventDefault();
              stepLegacyImage(1);
              return;
            }
            if (e.key === "ArrowUp" && colors.length > 1) {
              e.preventDefault();
              goLegacyColor(-1);
              return;
            }
            if (e.key === "ArrowDown" && colors.length > 1) {
              e.preventDefault();
              goLegacyColor(1);
              return;
            }
            if ((e.key === "Enter" || e.key === " ") && !isVideoMedia(mainSlide.storageKey, mainSlide.mimeType)) {
              e.preventDefault();
              onRequestFullView(fullViewGalleryIndex);
            }
          }}
          role={isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? undefined : "button"}
          tabIndex={isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? undefined : 0}
          aria-label={isVideoMedia(mainSlide.storageKey, mainSlide.mimeType) ? undefined : "Open full screen gallery"}
        >
          <CatalogThumbnail
            key={mainSlide.storageKey + String(safeIdx)}
            storageKey={mainSlide.storageKey}
            mimeType={mainSlide.mimeType}
            mode="stage"
            zoomed={isZoomed && !isVideoMedia(mainSlide.storageKey, mainSlide.mimeType)}
            zoomOrigin={zoomOrigin}
            alt={title}
            mediaClassName="product-storefront-gallery__media"
            priority="high"
          />
        </div>
        <ProductImageOverlays indicators={imageIndicators} variant="detail" />
        {whatsapp && whatsapp.enabled && whatsapp.phoneDigits.replace(/\D/g, "").length > 0 ? (
          <WhatsAppFab
            className="product-storefront-gallery__whatsapp"
            phoneDigits={whatsapp.phoneDigits}
            messageTemplate={whatsapp.messageTemplate}
            vars={{
              title: whatsapp.productTitle,
              url: whatsapp.productUrl,
              vendor: whatsapp.vendorCode?.trim() ?? "",
              sku: whatsapp.skuLine,
            }}
          />
        ) : null}
        {vendorLine || skuLine ? (
          <div className="product-storefront-gallery__codes" aria-label="Product codes">
            <button
              type="button"
              className="product-storefront-gallery__codes-toggle"
              onClick={() => setCodesExpanded((c) => !c)}
              aria-label={codesExpanded ? "Collapse codes" : "Expand codes"}
              title={codesExpanded ? "Collapse codes" : "Expand codes"}
            >
              <span className="product-storefront-gallery__codes-tag">
                ℹ {codesExpanded ? "Codes" : (skuLine ? `SKU: ${skuLine}` : "Codes")}
              </span>
              <span className="product-storefront-gallery__codes-arrow">{codesExpanded ? "▲" : "▼"}</span>
            </button>
            {codesExpanded ? (
              <div className="product-storefront-gallery__codes-tray">
                {vendorLine ? (
                  <span className="product-storefront-gallery__code" title={vendorLine}>
                    Vendor: {vendorLine.length > 22 ? `${vendorLine.slice(0, 20)}…` : vendorLine}
                  </span>
                ) : null}
                {skuLine ? (
                  <span className="product-storefront-gallery__code" title={skuLine}>
                    SKU: {skuLine.length > 28 ? `${skuLine.slice(0, 26)}…` : skuLine}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {colors.length > 0 ? (
        <ThumbnailRail
          label="Colours"
          variant="color"
          items={colors}
          activeIndex={bottomActive}
          onSelect={(j) => setMainIdx(angles.length + j)}
          onStep={goLegacyColor}
          prevAriaLabel="Previous colour"
          nextAriaLabel="Next colour"
        />
      ) : null}
    </div>
  );
}

/**
 * Storefront gallery: angle rail on top, colour rail below, or SKU matrix (colour = SKU → angles filtered by SKU).
 */
export function ProductStorefrontGallery(props: ProductStorefrontGalleryProps) {
  const { product, imageIndicators, title, onRequestFullView, onSkuSelectionChange, whatsapp } = props;
  const matrix = useSkuMatrixMode(product);
  if (matrix.active) {
    return (
      <SkuMatrixProductGallery
        product={product}
        facets={matrix.facets}
        imageIndicators={imageIndicators}
        title={title}
        onRequestFullView={onRequestFullView}
        onSkuSelectionChange={onSkuSelectionChange}
        whatsapp={whatsapp}
      />
    );
  }
  return (
    <LegacyProductStorefrontGallery
      product={product}
      imageIndicators={imageIndicators}
      title={title}
      onRequestFullView={onRequestFullView}
      onSkuSelectionChange={onSkuSelectionChange}
      whatsapp={whatsapp}
    />
  );
}
