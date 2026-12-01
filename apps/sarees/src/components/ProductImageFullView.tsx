import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isVideoMedia, mediaAssetUrl } from "../lib/commerceApi.js";
import { ProductCardPrices } from "./ProductCardPrices.js";
import { WhatsAppFab } from "./WhatsAppFab.js";

export type ProductImageFullViewWhatsapp = {
  enabled: boolean;
  phoneDigits: string;
  messageTemplate: string;
  productTitle: string;
  productUrl: string;
  vendorCode: string | null;
  skuLine: string;
};

export type ProductImageFullViewSlide = {
  storageKey: string;
  skuId?: string | null;
  skuCode?: string | null;
  role?: string | null;
  mimeType?: string | null;
};

export type ProductImageFullViewProps = {
  open: boolean;
  onClose: () => void;
  slides: readonly ProductImageFullViewSlide[];
  startIndex: number;
  title: string;
  minPriceMinor: number | null;
  currency: string | null;
  listPriceMinor: number | null;
  offerPriceMinor: number | null;
  offerType: string | null;
  offerCardText: string | null;
  vendorCode: string | null;
  skuCodes: readonly string[];
  activeSkuCode?: string | null;
  /** Floating WhatsApp on the image stage (same shell template as PDP gallery). */
  whatsapp?: ProductImageFullViewWhatsapp | null;
};

/**
 * Full-view lightbox: image-only stage with prev/next, pricing, offer caption, vendor code, SKUs.
 */
export function ProductImageFullView({
  open,
  onClose,
  slides,
  startIndex,
  title,
  minPriceMinor,
  currency,
  listPriceMinor,
  offerPriceMinor,
  offerType,
  offerCardText,
  vendorCode,
  skuCodes,
  activeSkuCode,
  whatsapp,
}: ProductImageFullViewProps) {
  const [active, setActive] = useState(0);
  const [broken, setBroken] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [codesExpanded, setCodesExpanded] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const go = useCallback(
    (delta: number) => {
      setActive((i) => {
        if (slides.length === 0) return i;
        return (i + delta + slides.length) % slides.length;
      });
    },
    [slides.length]
  );

  useEffect(() => {
    if (!open) {
      setIsPlaying(false);
      return;
    }
    const max = Math.max(0, slides.length - 1);
    const s = Math.min(Math.max(0, startIndex), max);
    setActive(s);
    setBroken(false);
  }, [open, startIndex, slides]);

  // Timely runner auto-play effect
  useEffect(() => {
    if (!open || !isPlaying || slides.length <= 1) return;
    const interval = setInterval(() => {
      go(1);
    }, 3500);
    return () => clearInterval(interval);
  }, [open, isPlaying, slides.length, go]);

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
      if (dx < 0) go(1);
      else go(-1);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
      if (e.key === " " || e.key === "p") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    queueMicrotask(() => closeBtnRef.current?.focus());
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose, go]);

  useEffect(() => {
    setBroken(false);
  }, [active, open]);

  if (!open || slides.length === 0) return null;

  const cur = slides[active];
  if (!cur?.storageKey) return null;

  const src = mediaAssetUrl(cur.storageKey.trim());
  const offerOn = Boolean(offerType && offerType.toLowerCase() !== "none");
  const caption = offerCardText?.trim() ?? "";
  const curSlideSku = cur.skuCode?.trim() || activeSkuCode?.trim() || (skuCodes.length > 0 ? skuCodes[0]?.trim() : "");

  const ui = (
    <div className="product-image-fullview" role="dialog" aria-modal="true" aria-labelledby="product-image-fullview-title">
      <button type="button" className="product-image-fullview__backdrop" aria-label="Close gallery" onClick={onClose} />
      <button
        ref={closeBtnRef}
        type="button"
        className="product-image-fullview__close"
        onClick={onClose}
        aria-label="Close"
      >
        ×
      </button>
      {slides.length > 1 ? (
        <button
          type="button"
          className="product-image-fullview__nav product-image-fullview__nav--prev"
          onClick={() => go(-1)}
          aria-label="Previous image"
        >
          ‹
        </button>
      ) : null}
      {slides.length > 1 ? (
        <button
          type="button"
          className="product-image-fullview__nav product-image-fullview__nav--next"
          onClick={() => go(1)}
          aria-label="Next image"
        >
          ›
        </button>
      ) : null}
      <div
        className="product-image-fullview__stage"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {!broken ? (
          isVideoMedia(cur.storageKey, cur.mimeType) ? (
            <video
              key={String(active) + src}
              src={src}
              controls
              autoPlay
              playsInline
              className="product-image-fullview__img"
              onError={() => setBroken(true)}
            />
          ) : (
            <img
              key={String(active) + src}
              src={src}
              alt=""
              className="product-image-fullview__img"
              onLoad={(e) => {
                if (e.currentTarget.naturalWidth <= 2 && e.currentTarget.naturalHeight <= 2) {
                  setBroken(true);
                }
              }}
              onError={() => setBroken(true)}
            />
          )
        ) : (
          <p className="product-image-fullview__img-fallback">Media unavailable</p>
        )}
        {vendorCode?.trim() || curSlideSku ? (
          <div className="product-image-fullview__codes" aria-label="Vendor and SKU">
            <button
              type="button"
              className="product-image-fullview__codes-toggle"
              onClick={() => setCodesExpanded((c) => !c)}
              aria-label={codesExpanded ? "Collapse codes" : "Expand codes"}
              title={codesExpanded ? "Collapse codes" : "Expand codes"}
            >
              <span>ℹ {codesExpanded ? "Hide codes" : (curSlideSku ? `SKU: ${curSlideSku}` : "Codes")}</span>
              <span className="product-image-fullview__codes-arrow">{codesExpanded ? "▲" : "▼"}</span>
            </button>
            {codesExpanded ? (
              <div className="product-image-fullview__codes-expanded">
                {vendorCode?.trim() ? (
                  <span className="product-image-fullview__code" title={vendorCode.trim()}>
                    Vendor: {vendorCode.trim()}
                  </span>
                ) : null}
                {curSlideSku ? (
                  <span className="product-image-fullview__code" title={curSlideSku}>
                    SKU: {curSlideSku}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {whatsapp && whatsapp.enabled && whatsapp.phoneDigits.replace(/\D/g, "").length > 0 ? (
          <WhatsAppFab
            className="product-image-fullview__whatsapp"
            phoneDigits={whatsapp.phoneDigits}
            messageTemplate={whatsapp.messageTemplate}
            vars={{
              title: whatsapp.productTitle,
              url: whatsapp.productUrl,
              vendor: whatsapp.vendorCode?.trim() ?? "",
              sku: whatsapp.skuLine,
            }}
            ariaLabel="Chat on WhatsApp about this product (opens in a new tab)"
          />
        ) : null}
      </div>
      <footer className="product-image-fullview__dock">
        <div className="product-image-fullview__dock-top">
          <h2 id="product-image-fullview-title" className="product-image-fullview__title">
            {title}
          </h2>
          {slides.length > 1 ? (
            <button
              type="button"
              className={`product-image-fullview__play-btn ${isPlaying ? "is-playing" : ""}`}
              onClick={() => setIsPlaying((p) => !p)}
              title={isPlaying ? "Pause auto runner" : "Play auto runner in timely fashion"}
              aria-label={isPlaying ? "Pause auto runner" : "Play auto runner in timely fashion"}
            >
              {isPlaying ? "⏸ Pause" : "▶ Auto Play"}
            </button>
          ) : null}
        </div>
        <ProductCardPrices
          variant="detail"
          className="product-image-fullview__prices"
          minPriceMinor={minPriceMinor}
          currency={currency}
          listPriceMinor={listPriceMinor}
          offerPriceMinor={offerPriceMinor}
          offerType={offerType}
          offerCardText={offerCardText}
        />
        {offerOn && caption ? <p className="product-image-fullview__caption">{caption}</p> : null}
        <details className="pdp-codes-accordion pdp-codes-accordion--fullview">
          <summary className="pdp-codes-accordion__summary">
            <span className="pdp-codes-accordion__badge">Product & SKU Codes</span>
            <span className="pdp-codes-accordion__val">{curSlideSku || vendorCode || "Details"}</span>
            <span className="pdp-codes-accordion__arrow" aria-hidden="true">▾</span>
          </summary>
          <div className="pdp-codes-accordion__body">
            {vendorCode?.trim() ? (
              <div className="pdp-page__meta-row">
                <dt>Vendor code</dt>
                <dd>{vendorCode.trim()}</dd>
              </div>
            ) : null}
            {curSlideSku ? (
              <div className="pdp-page__meta-row">
                <dt>SKU</dt>
                <dd>{curSlideSku}</dd>
              </div>
            ) : null}
          </div>
        </details>
        {slides.length > 1 ? (
          <p className="product-image-fullview__counter" aria-live="polite">
            {active + 1} / {slides.length}
          </p>
        ) : null}
      </footer>
    </div>
  );

  return createPortal(ui, document.body);
}
