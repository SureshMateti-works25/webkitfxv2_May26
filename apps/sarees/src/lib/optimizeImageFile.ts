const MAX_DIMENSION = 1920;
const JPEG_QUALITY = 0.86;
const MAX_PASSTHROUGH_BYTES = 1_200_000;
const WEB_SAFE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function toJpgFilename(name: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem || "image"}.jpg`;
}

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Normalizes and compresses large mobile camera/gallery images (e.g. Android 5-15MB photos
 * or missing/unusual MIME types) into a web-safe JPEG <= 1920px before uploading.
 * Falls back to the original file if the browser cannot decode or re-encode it.
 */
export async function optimizeImageForUpload(file: File): Promise<File> {
  if (typeof document === "undefined") return file;

  if (
    file.type.toLowerCase().startsWith("video/") ||
    /\.(mp4|webm|mov)$/i.test(file.name)
  ) {
    return file;
  }

  const isWebSafe = WEB_SAFE_TYPES.has(file.type.toLowerCase());
  if (isWebSafe && file.size > 0 && file.size <= MAX_PASSTHROUGH_BYTES) {
    return file;
  }

  try {
    let width = 0;
    let height = 0;
    let source: CanvasImageSource | null = null;
    let bitmap: ImageBitmap | null = null;

    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file);
        width = bitmap.width;
        height = bitmap.height;
        source = bitmap;
      } catch {
        bitmap = null;
      }
    }

    if (!source) {
      const img = await loadHtmlImage(file);
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      source = img;
    }

    if (!width || !height) {
      bitmap?.close();
      return file;
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap?.close();
      return file;
    }

    ctx.drawImage(source, 0, 0, targetW, targetH);
    bitmap?.close();

    const blob = await canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY);
    if (!blob || blob.size === 0) return file;

    // Keep original if it was already web-safe and smaller than the re-encoded JPEG.
    if (isWebSafe && file.size > 0 && blob.size >= file.size && scale === 1) {
      return file;
    }

    return new File([blob], toJpgFilename(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    if (!file.type) {
      return new File([file], file.name || "upload.jpg", {
        type: "image/jpeg",
        lastModified: file.lastModified || Date.now(),
      });
    }
    return file;
  }
}
