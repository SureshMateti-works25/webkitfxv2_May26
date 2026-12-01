import { useEffect, useId, useRef, useState } from "react";
import {
  formatCommerceApiError,
  getVendorProductWorkspace,
  putVendorProductWorkspace,
  uploadVendorProductMedia,
  type VendorWorkspaceSku,
} from "../lib/commerceApi.js";
import { optimizeImageForUpload } from "../lib/optimizeImageFile.js";

const CREATE_NEW_SKU = "__create__";

type StagedColorRow = {
  uid: string;
  file: File;
  previewUrl: string;
  targetSkuId: string;
  newSkuCode: string;
};

export type BulkColorMediaUploaderProps = {
  token: string;
  productId: string;
  existingSkus: VendorWorkspaceSku[];
  rolePresets: readonly string[];
  disabled?: boolean;
  onError: (msg: string | null) => void;
  onUploaded: (summaryMessage: string) => Promise<void> | void;
};

function stripFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function deriveSkuCodeFromFilename(filename: string): string {
  const stem = stripFileExtension(filename).trim().toLowerCase();
  const slug = stem
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 64) || "color";
}

export function matchExistingSkuId(
  filename: string,
  existingSkus: VendorWorkspaceSku[]
): string {
  const stem = stripFileExtension(filename).trim().toLowerCase();
  const norm = deriveSkuCodeFromFilename(filename);
  if (!stem && !norm) return CREATE_NEW_SKU;

  const exact = existingSkus.find((s) => {
    const code = s.skuCode.trim().toLowerCase();
    return code === stem || code === norm;
  });
  if (exact) return exact.id;

  const tokenMatches = existingSkus.filter((s) => {
    const tokens = s.skuCode
      .trim()
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return tokens.includes(norm);
  });
  if (tokenMatches.length === 1) return tokenMatches[0]!.id;

  return CREATE_NEW_SKU;
}

function revokeRowUrls(rows: readonly StagedColorRow[]): void {
  for (const r of rows) {
    URL.revokeObjectURL(r.previewUrl);
  }
}

export function BulkColorMediaUploader({
  token,
  productId,
  existingSkus,
  rolePresets,
  disabled = false,
  onError,
  onUploaded,
}: BulkColorMediaUploaderProps) {
  const datalistId = useId();
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rowsRef = useRef<StagedColorRow[]>([]);
  const [batchRole, setBatchRole] = useState("front");
  const [rows, setRows] = useState<StagedColorRow[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  rowsRef.current = rows;

  useEffect(() => {
    return () => {
      revokeRowUrls(rowsRef.current);
    };
  }, []);

  const productTag = productId.replace(/[^a-z0-9]/gi, "").slice(-4).toLowerCase() || "p1";
  const savedSkus = existingSkus.filter((s) => s.id.trim().length > 0);
  const isBusy = disabled || uploading;

  const autoNumberColors = () => {
    setRows((prev) =>
      prev.map((r, i) => {
        const num = String(existingSkus.length + i + 1).padStart(2, "0");
        return {
          ...r,
          targetSkuId: CREATE_NEW_SKU,
          newSkuCode: `Color-${num}-${productTag}`,
        };
      })
    );
  };

  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    setLocalError(null);
    onError(null);
    const additions: StagedColorRow[] = files.map((file, i) => {
      const derived = deriveSkuCodeFromFilename(file.name);
      const isGeneric = /^([a-z_-]*\d+|image|img|photo|whatsapp.*|dsc.*)$/i.test(derived);
      const suggestedSku = isGeneric
        ? `Color-${String(existingSkus.length + rows.length + i + 1).padStart(2, "0")}-${productTag}`
        : derived;
      return {
        uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        targetSkuId: CREATE_NEW_SKU,
        newSkuCode: suggestedSku,
      };
    });
    setRows((prev) => [...prev, ...additions]);
  };

  const removeRow = (uid: string) => {
    setRows((prev) => {
      const target = prev.find((r) => r.uid === uid);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((r) => r.uid !== uid);
    });
  };

  const clearRows = () => {
    setRows((prev) => {
      revokeRowUrls(prev);
      return [];
    });
  };

  const updateRow = (uid: string, patch: Partial<StagedColorRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const onUploadAll = async () => {
    if (isBusy || rows.length === 0 || !productId || !token) return;
    setLocalError(null);
    onError(null);

    const role = batchRole.trim() || "front";
    for (const row of rows) {
      if (row.targetSkuId === CREATE_NEW_SKU && !row.newSkuCode.trim()) {
        const msg = `Enter a SKU code for "${row.file.name}" or choose an existing variant.`;
        setLocalError(msg);
        onError(msg);
        return;
      }
    }

    setUploading(true);
    setUploadProgress("Preparing…");
    const uploadedUids = new Set<string>();
    try {
      const latestWs = await getVendorProductWorkspace(token, productId);
      const latestSavedSkus = latestWs.skus.filter((s) => s.id.trim().length > 0);
      const existingByCodeLc = new Map<string, string>();
      for (const s of latestSavedSkus) {
        const lc = s.skuCode.trim().toLowerCase();
        if (lc && s.id) existingByCodeLc.set(lc, s.id);
      }

      const newSkuCodesToCreate: string[] = [];
      const seenNewLc = new Set<string>();
      for (const row of rows) {
        if (row.targetSkuId !== CREATE_NEW_SKU) continue;
        const code = row.newSkuCode.trim().slice(0, 64);
        const lc = code.toLowerCase();
        if (!existingByCodeLc.has(lc) && !seenNewLc.has(lc)) {
          seenNewLc.add(lc);
          newSkuCodesToCreate.push(code);
        }
      }

      let codeToSkuId = new Map(existingByCodeLc);
      const originalLcToFinalLc = new Map<string, string>();

      if (newSkuCodesToCreate.length > 0) {
        setUploadProgress(`Creating ${newSkuCodesToCreate.length} colour SKU(s)…`);
        const baseSkusPayload = latestSavedSkus.map((r) => ({
          id: r.id || undefined,
          skuCode: r.skuCode,
          barcode: r.barcode ?? undefined,
          status: r.status,
          listPriceMinor: r.listPriceMinor,
          compareAtPriceMinor: r.compareAtPriceMinor,
        }));

        try {
          await putVendorProductWorkspace(token, productId, {
            skus: [
              ...baseSkusPayload,
              ...newSkuCodesToCreate.map((code) => ({
                skuCode: code,
                status: "active",
                listPriceMinor: null,
                compareAtPriceMinor: null,
              })),
            ],
          });
        } catch {
          // If another product in the tenant already owns one of these SKU codes (e.g. "Color-01" or "red"),
          // retry once with a unique product-scoped suffix so the batch upload succeeds cleanly.
          const uniqueSuffix = `${productTag}-${Math.random().toString(36).slice(2, 5)}`;
          const disambiguatedCodes = newSkuCodesToCreate.map((code) => {
            const next = `${code.slice(0, 54)}-${uniqueSuffix}`;
            originalLcToFinalLc.set(code.toLowerCase(), next.toLowerCase());
            return next;
          });
          await putVendorProductWorkspace(token, productId, {
            skus: [
              ...baseSkusPayload,
              ...disambiguatedCodes.map((code) => ({
                skuCode: code,
                status: "active",
                listPriceMinor: null,
                compareAtPriceMinor: null,
              })),
            ],
          });
        }

        const refreshed = await getVendorProductWorkspace(token, productId);
        codeToSkuId = new Map<string, string>();
        for (const s of refreshed.skus) {
          const lc = s.skuCode.trim().toLowerCase();
          if (lc && s.id) codeToSkuId.set(lc, s.id);
        }
      }

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx]!;
        setUploadProgress(`Uploading ${idx + 1} of ${rows.length}…`);
        const origLc = row.newSkuCode.trim().slice(0, 64).toLowerCase();
        const resolvedLc = originalLcToFinalLc.get(origLc) ?? origLc;
        const skuId =
          row.targetSkuId !== CREATE_NEW_SKU
            ? row.targetSkuId
            : codeToSkuId.get(resolvedLc);
        if (!skuId) {
          throw new Error(`Could not resolve SKU for "${row.file.name}".`);
        }
        const preparedFile = await optimizeImageForUpload(row.file);
        await uploadVendorProductMedia(token, productId, preparedFile, { role, skuId });
        uploadedUids.add(row.uid);
      }

      const count = rows.length;
      clearRows();
      await onUploaded(
        `Uploaded ${count} colour ${count === 1 ? "image" : "images"} for "${role}".`
      );
    } catch (err) {
      if (uploadedUids.size > 0) {
        setRows((prev) => {
          const remaining: StagedColorRow[] = [];
          for (const r of prev) {
            if (uploadedUids.has(r.uid)) URL.revokeObjectURL(r.previewUrl);
            else remaining.push(r);
          }
          return remaining;
        });
        await onUploaded(
          `Uploaded ${uploadedUids.size} colour ${uploadedUids.size === 1 ? "image" : "images"} before an error stopped the batch.`
        );
      }
      const msg = formatCommerceApiError(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="vendor-media-upload vendor-media-upload--bulk">
      <h3 className="vendor-media-upload__subhead">Upload all colours at once (per angle)</h3>
      <p className="vendor-workspace-section__hint">
        Have one photo per colour (for example <code>red.jpg</code>, <code>blue.jpg</code>,{" "}
        <code>green.jpg</code>)? Pick the angle once, select all colour images together, and map each file to an
        existing variant or auto-create new SKUs from the filenames.
      </p>

      <div className="vendor-media-upload__row">
        <label className="vendor-field vendor-field--grow">
          <span>Angle / role for all selected files</span>
          <input
            list={datalistId}
            value={batchRole}
            onChange={(e) => setBatchRole(e.target.value)}
            placeholder="e.g. front, hero, drape, pallu"
            autoComplete="off"
            disabled={isBusy}
          />
          <datalist id={datalistId}>
            {rolePresets.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
      </div>

      <div className="vendor-media-upload__actions">
        <input
          id={fileInputId}
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="vendor-media-upload__input-native"
          disabled={isBusy || !productId}
          onChange={(e) => {
            const picked = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = "";
            addFiles(picked);
          }}
        />
        <label
          htmlFor={fileInputId}
          className={`shell-btn shell-btn--outline${isBusy || !productId ? " shell-btn--disabled" : ""}`}
        >
          Choose colour images (all at once)
        </label>
        {rows.length > 0 ? (
          <>
            <button
              type="button"
              className="shell-btn shell-btn--primary"
              disabled={isBusy}
              onClick={() => void onUploadAll()}
            >
              {uploading
                ? uploadProgress || "Uploading batch…"
                : `Upload ${rows.length} colour ${rows.length === 1 ? "image" : "images"}`}
            </button>
            <button
              type="button"
              className="shell-btn shell-btn--ghost"
              disabled={isBusy}
              onClick={autoNumberColors}
              title="Auto-name all rows as Color-01, Color-02, etc."
            >
              Auto-name colours (Color 1, 2…)
            </button>
            <button
              type="button"
              className="shell-btn shell-btn--outline"
              disabled={isBusy}
              onClick={clearRows}
            >
              Clear list
            </button>
          </>
        ) : null}
      </div>

      {localError ? (
        <p role="alert" className="vendor-products-page__error" style={{ marginTop: "0.75rem" }}>
          {localError}
        </p>
      ) : null}

      {(() => {
        if (rows.length <= 1) return null;
        const first = rows[0]?.targetSkuId;
        const allSame = first && first !== CREATE_NEW_SKU && rows.every((r) => r.targetSkuId === first);
        if (!allSame) return null;
        const skuLabel = savedSkus.find((s) => s.id === first)?.skuCode ?? "selected SKU";
        return (
          <div
            style={{
              margin: "0.6rem 0",
              padding: "0.65rem 0.85rem",
              background: "#fff8e6",
              border: "1px solid #f6d28b",
              borderRadius: "8px",
              color: "#744210",
              fontSize: "0.86rem",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem 0.8rem",
            }}
            role="status"
          >
            <span>
              ⚠️ <strong>All photos are assigned to the same variant ({skuLabel}).</strong> On the storefront, each distinct colour must have its own SKU to appear in the <strong>COLOURS</strong> rail.
            </span>
            <button
              type="button"
              className="shell-btn shell-btn--sm shell-btn--primary"
              onClick={autoNumberColors}
            >
              Split into separate colour SKUs
            </button>
          </div>
        );
      })()}

      {rows.length > 0 ? (
        <div className="vendor-table-wrap vendor-media-bulk-table-wrap">
          <table className="vendor-table vendor-media-bulk-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>File</th>
                <th>Target variant / SKU</th>
                <th>New SKU code</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.uid}>
                  <td data-label="Image">
                    <img
                      src={row.previewUrl}
                      alt=""
                      className="vendor-media-bulk-thumb"
                    />
                  </td>
                  <td data-label="File" className="vendor-media-bulk-filename">{row.file.name}</td>
                  <td data-label="Target variant / SKU">
                    <select
                      aria-label={`Target SKU for ${row.file.name}`}
                      value={row.targetSkuId}
                      disabled={isBusy}
                      onChange={(e) =>
                        updateRow(row.uid, { targetSkuId: e.target.value })
                      }
                    >
                      <option value={CREATE_NEW_SKU}>+ Create new SKU</option>
                      {savedSkus.map((s) => (
                        <option key={s.id} value={s.id}>
                          Variant: {s.skuCode || s.id}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="New SKU code">
                    {row.targetSkuId === CREATE_NEW_SKU ? (
                      <input
                        aria-label={`New SKU code for ${row.file.name}`}
                        value={row.newSkuCode}
                        disabled={isBusy}
                        placeholder="e.g. red"
                        onChange={(e) =>
                          updateRow(row.uid, { newSkuCode: e.target.value })
                        }
                      />
                    ) : (
                      <span className="vendor-media-bulk-existing-note">
                        Using existing SKU
                      </span>
                    )}
                  </td>
                  <td className="vendor-media-bulk-actions-cell">
                    <button
                      type="button"
                      className="vendor-media-card__remove"
                      disabled={isBusy}
                      aria-label={`Remove ${row.file.name} from batch`}
                      onClick={() => removeRow(row.uid)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
