import { useState, type ChangeEvent } from "react";
import { useAuth } from "../auth/AuthContext.js";
import { formatCommerceApiError, tryOnSaree } from "../lib/commerceApi.js";

export interface AiSelfieMirrorPanelProps {
  productId: string;
  productTitle: string;
  storageKey?: string | null;
}

export function AiSelfieMirrorPanel({ productId, productTitle, storageKey }: AiSelfieMirrorPanelProps) {
  const { getAccessToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [selfiePreviewUrl, setSelfiePreviewUrl] = useState<string | null>(null);
  const [resultImageUrl, setResultImageUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (selfiePreviewUrl) URL.revokeObjectURL(selfiePreviewUrl);
    setSelfieFile(file);
    setSelfiePreviewUrl(URL.createObjectURL(file));
    setResultImageUrl(null);
    setError(null);
  }

  async function handleGenerate() {
    if (!selfieFile) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await tryOnSaree(productId, selfieFile, getAccessToken(), storageKey);
      setResultImageUrl(res.imageDataUrl);
    } catch (err) {
      setError(formatCommerceApiError(err));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section
      style={{
        marginTop: 14,
        border: "1px solid #fde68a",
        borderRadius: 12,
        background: "linear-gradient(135deg, #fffbeb 0%, #ffffff 100%)",
        padding: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 14, color: "#78350f" }}>AI Selfie Mirror (Virtual Try-On)</strong>
          <div style={{ fontSize: 12, color: "#92400e", marginTop: 2 }}>
            Upload your full-length photo to preview how this saree drapes on you.
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setOpen((v) => !v)}
          style={{ fontSize: 12, padding: "6px 12px" }}
        >
          {open ? "Hide Mirror" : "Try This Saree On"}
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 12, borderTop: "1px solid #fde68a", paddingTop: 12 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <label
              style={{
                display: "inline-block",
                padding: "7px 12px",
                borderRadius: 8,
                border: "1px solid #b45309",
                background: "#fff",
                color: "#7c2d12",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {selfieFile ? "Change Full Photo" : "Upload Full-Length Photo"}
              <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: "none" }} />
            </label>

            {selfieFile && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={generating}
                onClick={() => void handleGenerate()}
                style={{ fontSize: 12, padding: "7px 14px" }}
              >
                {generating ? "Draping Saree (~15s)..." : "Preview Saree On Me"}
              </button>
            )}
          </div>

          {error && (
            <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 12 }}>
              {error}
            </div>
          )}

          {(selfiePreviewUrl || resultImageUrl) && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginTop: 12 }}>
              {selfiePreviewUrl && (
                <div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: "#6b7280", marginBottom: 4 }}>Your Photo</div>
                  <img
                    src={selfiePreviewUrl}
                    alt="Uploaded selfie"
                    style={{ width: "100%", maxHeight: 280, objectFit: "cover", borderRadius: 8, border: "1px solid #e5e7eb" }}
                  />
                </div>
              )}

              {resultImageUrl && (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: "#78350f" }}>AI Mirror Preview</span>
                    <a
                      href={resultImageUrl}
                      download={`${productTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-tryon.png`}
                      style={{ fontSize: 11, color: "#9a3412", textDecoration: "underline" }}
                    >
                      Download
                    </a>
                  </div>
                  <img
                    src={resultImageUrl}
                    alt={`Virtual try-on of ${productTitle}`}
                    style={{ width: "100%", maxHeight: 280, objectFit: "cover", borderRadius: 8, border: "2px solid #b45309" }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
