import { useState } from "react";
import { mediaAssetUrl } from "../lib/commerceApi.js";

type Props = {
  storageKey: string | null | undefined;
  alt?: string;
  className?: string;
  /** Applied to the wrapper; image fills it */
  mediaClassName?: string;
  /** Set `high` for main above-the-fold product images (avoids lazy deferral). */
  priority?: "high" | "low";
};

/**
 * Product card / rail thumbnail: resolves /media via Vite proxy, shows placeholder on missing key or load error.
 */
export function CatalogThumbnail({ storageKey, alt = "", className = "", mediaClassName = "", priority }: Props) {
  const [brokenKey, setBrokenKey] = useState<string | null>(null);
  const trimmed = storageKey?.trim() ?? "";
  const isTinySeedPlaceholder = /^(?:t1\/)?(?:p_kj001|p_gr_demo_)/i.test(trimmed);
  const broken = isTinySeedPlaceholder || (trimmed.length > 0 && brokenKey === trimmed);
  const src = trimmed.length > 0 && !broken ? mediaAssetUrl(trimmed) : null;

  return (
    <div className={`catalog-thumb ${className}`.trim()}>
      <div className={`catalog-thumb__media ${mediaClassName}`.trim()}>
        {src ? (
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
            className="catalog-thumb__img"
          />
        ) : null}
      </div>
    </div>
  );
}
