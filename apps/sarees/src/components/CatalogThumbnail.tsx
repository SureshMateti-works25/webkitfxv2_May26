import { useState } from "react";
import { isVideoMedia, mediaAssetUrl } from "../lib/commerceApi.js";

type Props = {
  storageKey: string | null | undefined;
  mimeType?: string | null;
  alt?: string;
  className?: string;
  /** Applied to the wrapper; image fills it */
  mediaClassName?: string;
  /** Set `high` for main above-the-fold product images (avoids lazy deferral). */
  priority?: "high" | "low";
  /** `stage` renders interactive video controls; `thumb` renders a muted video preview with play badge. */
  mode?: "thumb" | "stage";
  /** When true, scales image on the main stage for detail inspection. */
  zoomed?: boolean;
  zoomOrigin?: { x: number; y: number };
};

/**
 * Product card / rail thumbnail: resolves /media via Vite proxy, shows placeholder on missing key or load error.
 */
export function CatalogThumbnail({
  storageKey,
  mimeType,
  alt = "",
  className = "",
  mediaClassName = "",
  priority,
  mode = "thumb",
  zoomed = false,
  zoomOrigin = { x: 50, y: 35 },
}: Props) {
  const [brokenKey, setBrokenKey] = useState<string | null>(null);
  const trimmed = storageKey?.trim() ?? "";
  const isTinySeedPlaceholder = /^(?:t1\/)?(?:p_kj001|p_gr_demo_)/i.test(trimmed);
  const broken = isTinySeedPlaceholder || (trimmed.length > 0 && brokenKey === trimmed);
  const src = trimmed.length > 0 && !broken ? mediaAssetUrl(trimmed) : null;
  const isVideo = isVideoMedia(trimmed, mimeType);

  return (
    <div className={`catalog-thumb ${className}`.trim()}>
      <div className={`catalog-thumb__media ${mediaClassName}`.trim()}>
        {src && isVideo ? (
          mode === "stage" ? (
            <video
              src={src}
              controls
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              onError={() => setBrokenKey(trimmed)}
              className="catalog-thumb__img catalog-thumb__video"
            />
          ) : (
            <>
              <video
                src={src}
                muted
                playsInline
                preload="metadata"
                onError={() => setBrokenKey(trimmed)}
                className="catalog-thumb__img"
              />
              <span className="catalog-thumb__play-badge" aria-label="Video">
                ▶
              </span>
            </>
          )
        ) : src ? (
          <img
            src={src}
            alt={alt}
            loading={priority === "high" ? undefined : "lazy"}
            fetchPriority={priority}
            decoding="async"
            onLoad={(e) => {
              if (e.currentTarget.naturalWidth <= 2 && e.currentTarget.naturalHeight <= 2) {
                setBrokenKey(trimmed);
              }
            }}
            onError={() => setBrokenKey(trimmed)}
            className={`catalog-thumb__img${zoomed ? " catalog-thumb__img--zoomed" : ""}`}
            style={
              zoomed
                ? {
                    transform: "scale(1.85)",
                    transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                  }
                : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
}
