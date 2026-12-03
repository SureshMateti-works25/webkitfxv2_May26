export type SkinToneCode = "fair_cool" | "wheatish_warm" | "dusky_rich" | "olive_neutral";

export interface SkinToneAnalysis {
  skinTone: SkinToneCode;
  label: string;
  undertone: string;
  swatchHex: string;
  recommendedColors: string[];
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function rgbToLab(r: number, g: number, b: number): { L: number; a: number; b: number } {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

function toHex(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
}

export async function analyzeSkinToneFromImage(
  file: File,
  samplePoint?: { xNorm: number; yNorm: number }
): Promise<SkinToneAnalysis> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 240;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(16, Math.round(bitmap.width * scale));
  const h = Math.max(16, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported in this browser.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const cx = Math.round((samplePoint?.xNorm ?? 0.5) * w);
  const cy = Math.round((samplePoint?.yNorm ?? 0.45) * h);
  const radius = Math.max(8, Math.round(Math.min(w, h) * 0.14));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = Math.max(0, cy - radius); y < Math.min(h, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x < Math.min(w, cx + radius); x++) {
      const idx = (y * w + x) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      // Filter near-black shadows and blown-out white highlights
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 35 || lum > 240) continue;
      // Basic skin-hue heuristic (R >= G >= B*0.85)
      if (r >= g * 0.95 && g >= b * 0.85) {
        sumR += r;
        sumG += g;
        sumB += b;
        count++;
      }
    }
  }

  if (count < 10) {
    // Fallback to center patch average without strict hue filter
    for (let y = Math.max(0, cy - radius); y < Math.min(h, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x < Math.min(w, cx + radius); x++) {
        const idx = (y * w + x) * 4;
        sumR += imgData[idx];
        sumG += imgData[idx + 1];
        sumB += imgData[idx + 2];
        count++;
      }
    }
  }

  const avgR = sumR / Math.max(1, count);
  const avgG = sumG / Math.max(1, count);
  const avgB = sumB / Math.max(1, count);
  const swatchHex = `#${toHex(avgR)}${toHex(avgG)}${toHex(avgB)}`;

  const lab = rgbToLab(avgR, avgG, avgB);
  const ita = (Math.atan2(lab.L - 50, Math.max(1, lab.b)) * 180) / Math.PI;

  if (ita > 41) {
    return {
      skinTone: "fair_cool",
      label: "Fair / Cool Undertone",
      undertone: "Cool / Rosy",
      swatchHex,
      recommendedColors: ["Pastel Pink", "Lavender", "Emerald", "Royal Blue", "Silver"],
    };
  }
  if (ita < 16) {
    return {
      skinTone: "dusky_rich",
      label: "Dusky / Rich Undertone",
      undertone: "Deep / Radiant",
      swatchHex,
      recommendedColors: ["Antique Gold", "Coral", "Magenta", "Peacock Blue", "Ivory"],
    };
  }
  if (lab.b - lab.a > 8) {
    return {
      skinTone: "wheatish_warm",
      label: "Wheatish / Warm Undertone",
      undertone: "Warm / Golden",
      swatchHex,
      recommendedColors: ["Maroon", "Mustard", "Emerald", "Gold", "Wine"],
    };
  }
  return {
    skinTone: "olive_neutral",
    label: "Olive / Neutral Undertone",
    undertone: "Neutral / Balanced",
    swatchHex,
    recommendedColors: ["Rose", "Teal", "Wine", "Sage", "Copper"],
  };
}
