/**
 * Base URL for Commerce.Api (auth, catalog, media).
 * - If `VITE_COMMERCE_API_URL` / `VITE_CATALOG_API_URL` is set → use it (Azure CI, or override local).
 * - **Dev default:** `http://localhost:5055` for API `fetch`; **images** use same-origin `/media/...` (Vite proxies to
 *   Commerce.Api) whenever the configured API is loopback port 5055. Commerce.Api CORS allows Vite ports for JSON calls.
 * - Production build without env → `http://localhost:5055` (set `VITE_COMMERCE_API_URL` in real deploys / SWA).
 */
const fromEnv =
  (import.meta.env.VITE_COMMERCE_API_URL as string | undefined) ??
  (import.meta.env.VITE_CATALOG_API_URL as string | undefined);
const trimmed = fromEnv?.trim().replace(/\/$/, "");
const LOCAL_COMMERCE_ORIGIN = "http://localhost:5055";
const BASE =
  trimmed && trimmed.length > 0
    ? trimmed
    : import.meta.env.DEV
      ? LOCAL_COMMERCE_ORIGIN
      : "http://localhost:5055";

export type AuthSuccess = {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  userId: string;
  email: string;
  role: string;
};

async function parseAuthResponse(res: Response): Promise<AuthSuccess> {
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return {
    accessToken: String(data.accessToken ?? ""),
    tokenType: String(data.tokenType ?? "Bearer"),
    expiresIn: Number(data.expiresIn ?? 0),
    userId: String(data.userId ?? ""),
    email: String(data.email ?? ""),
    role: String(data.role ?? "shopper"),
  };
}

export async function loginWithPassword(email: string, password: string): Promise<AuthSuccess> {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return parseAuthResponse(res);
}

export type RegisterParams = {
  email: string;
  password: string;
  role: "shopper" | "vendor";
  profile?: Record<string, unknown>;
};

export async function registerAccount(params: RegisterParams): Promise<AuthSuccess> {
  const res = await fetch(`${BASE}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      email: params.email,
      password: params.password,
      role: params.role,
      profile: params.profile ?? undefined,
    }),
  });
  return parseAuthResponse(res);
}

export async function changePassword(accessToken: string, currentPassword: string, newPassword: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/auth/password/change`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `HTTP ${res.status}`);
  }
}

export async function requestForgotPasswordCode(email: string): Promise<{ message: string }> {
  const res = await fetch(`${BASE}/api/v1/auth/password/forgot/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return { message: data.message ?? "Verification code sent if the account exists." };
}

export async function forgotPassword(email: string, resetToken: string, newPassword: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/auth/password/forgot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID },
    body: JSON.stringify({ email, resetToken, newPassword }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `HTTP ${res.status}`);
  }
}

export async function getAuthMe(accessToken: string): Promise<{
  userId: string;
  email: string;
  role: string;
  tenantId: string;
  profile?: Record<string, unknown> | null;
} | null> {
  const res = await fetch(`${BASE}/api/v1/auth/me`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) return null;
  return (await res.json()) as {
    userId: string;
    email: string;
    role: string;
    tenantId: string;
    profile?: Record<string, unknown> | null;
  };
}

export function getCommerceApiBase(): string {
  return BASE;
}

/** In dev, use same-origin `/media` so Vite proxies — including when `.env` sets the API to `localhost`/`127.0.0.1:5055`. */
function useRelativeDevMedia(): boolean {
  if (!import.meta.env.DEV) return false;
  if (!trimmed || trimmed.length === 0) return true;
  try {
    const u = new URL(trimmed);
    const h = u.hostname.toLowerCase();
    const port = u.port || (u.protocol === "https:" ? "443" : "80");
    return (h === "localhost" || h === "127.0.0.1") && port === "5055";
  } catch {
    return false;
  }
}

/**
 * Public URL for a stored media blob.
 * Default local dev: same-origin `/media/...` (Vite → Commerce.Api). Remote `VITE_COMMERCE_API_URL`: absolute under that base.
 */
export function mediaAssetUrl(storageKey: string): string {
  let key = storageKey.trim().replace(/^\/+/, "").replace(/\\/g, "/");
  if (/^media\//i.test(key)) key = key.replace(/^media\//i, "");
  const prefix = "/media";
  const path =
    !key
      ? prefix
      : `${prefix}/${key
          .split("/")
          .filter((s) => s.length > 0)
          .map((p) => encodeURIComponent(p))
          .join("/")}`;
  if (useRelativeDevMedia()) return path;
  const origin = BASE.replace(/\/$/, "");
  return `${origin}${path}`;
}

/** Default tenant for Commerce.Api (header `X-Tenant-Id`). */
export const DEFAULT_COMMERCE_TENANT_ID =
  (import.meta.env.VITE_COMMERCE_TENANT_ID as string | undefined)?.trim() || "t1";

/**
 * Storefront vertical: `application_type` lookup row id (e.g. `app_sr`).
 * Commerce.Api accepts this on `productTypeId` query params and resolves catalog scope.
 */
export const CATALOG_APPLICATION_TYPE_LOOKUP_ID =
  (
    (import.meta.env.VITE_CATALOG_APPLICATION_TYPE_ID as string | undefined) ??
    (import.meta.env.VITE_CATALOG_PRODUCT_TYPE_ID as string | undefined)
  )?.trim() || "app_sr";

/** @deprecated Use {@link CATALOG_APPLICATION_TYPE_LOOKUP_ID}. */
export const CATALOG_PRODUCT_TYPE_ID = CATALOG_APPLICATION_TYPE_LOOKUP_ID;

function appendStorefrontCatalogScopeParam(qs: URLSearchParams): void {
  const id = CATALOG_APPLICATION_TYPE_LOOKUP_ID.trim();
  if (id) qs.set("productTypeId", id);
}

export function commerceAuthorizedHeaders(accessToken: string): HeadersInit {
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID,
    Authorization: `Bearer ${accessToken}`,
  };
}

export function commerceTenantHeaders(): HeadersInit {
  return {
    Accept: "application/json",
    "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID,
  };
}

async function readCommerceErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (text) {
      try {
        const data = JSON.parse(text) as {
          error?: string;
          title?: string;
          detail?: string;
          message?: string;
        };
        if (typeof data.error === "string" && data.error.length > 0) return data.error;
        if (typeof data.detail === "string" && data.detail.length > 0) return data.detail;
        if (typeof data.title === "string" && data.title.length > 0) return data.title;
        if (typeof data.message === "string" && data.message.length > 0) return data.message;
      } catch {
        if (text.length > 0 && text.length < 400) return text;
      }
    }
  } catch {
    /* ignore */
  }
  if (res.status === 401)
    return "Not signed in or session expired. Sign in again and retry.";
  if (res.status === 403)
    return "Access denied (403). For product images you must use a vendor account and own that product.";
  return `Request failed (${res.status})`;
}

/** Legacy `lookup_types.id`; Commerce.Api uses `product_departments` after seed migration. */
export function commerceLookupTypeIdForTypePath(lookupTypeId: string): string {
  const id = lookupTypeId.trim();
  return id === "product_department" ? "product_departments" : id;
}

export type CatalogCategoryRow = {
  id: string;
  parentId: string | null;
  parentValueId: string | null;
  slug: string;
  label: string;
  imageStorageKey: string | null;
  sortOrder: number;
};

export async function listCatalogCategories(): Promise<CatalogCategoryRow[]> {
  const qs = new URLSearchParams();
  appendStorefrontCatalogScopeParam(qs);
  qs.set("includeAllProductCategories", "true");
  qs.set("includeDepartmentCategoryShell", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(`${BASE}/api/v1/catalog/categories${suffix}`, {
    cache: "no-store",
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Array<{
    id: string;
    parentId: string | null;
    parentValueId?: string | null;
    slug: string;
    label?: string;
    imageStorageKey?: string | null;
    sortOrder: number;
  }>;
  return raw.map((r) => ({
    id: r.id,
    parentId: r.parentId,
    parentValueId:
      typeof r.parentValueId === "string" && r.parentValueId.trim().length > 0 ? r.parentValueId.trim() : null,
    slug: r.slug,
    label: (typeof r.label === "string" && r.label.trim().length > 0 ? r.label : r.slug).trim(),
    imageStorageKey:
      typeof r.imageStorageKey === "string" && r.imageStorageKey.trim().length > 0 ? r.imageStorageKey.trim() : null,
    sortOrder: r.sortOrder,
  }));
}

/** Configurable lookup type (Commerce.Api `lookup_types`). */
export type CommerceLookupTypeDto = {
  id: string;
  title: string;
  description: string | null;
  parentLookupTypeId: string | null;
  parentFieldLabel: string | null;
  entryIdPrefix: string;
};

/** One row in `lookup_values` (parent row lives in the type named by `parentLookupTypeId` on the owning type). */
export type CommerceLookupValueDto = {
  id: string;
  lookupTypeId: string;
  code: string;
  label: string;
  sortOrder: number;
  parentValueId: string | null;
  /** Optional merchandising tree parent (`product_categories` → another category id). */
  merchandisingParentId: string | null;
  /** Optional storefront tile image (media storage key). */
  imageStorageKey: string | null;
};

export function parseCommerceLookupValueFromApi(
  v: Partial<CommerceLookupValueDto> & { id: string; lookupTypeId: string }
): CommerceLookupValueDto {
  const row = v as Record<string, unknown>;
  const imgRaw = row.imageStorageKey ?? row.ImageStorageKey;
  const imgStr = typeof imgRaw === "string" ? imgRaw.trim() : "";
  const mpRaw = row.merchandisingParentId ?? row.MerchandisingParentId;
  const mpStr = typeof mpRaw === "string" ? mpRaw.trim() : "";
  return {
    id: v.id,
    lookupTypeId: v.lookupTypeId,
    code: String(v.code ?? ""),
    label: String(v.label ?? ""),
    sortOrder: typeof v.sortOrder === "number" ? v.sortOrder : 0,
    parentValueId: v.parentValueId ?? null,
    merchandisingParentId: mpStr.length > 0 ? mpStr : null,
    imageStorageKey: imgStr.length > 0 ? imgStr : null,
  };
}

export type CommerceLookupBundleDto = {
  version: string;
  types: CommerceLookupTypeDto[];
  valuesByLookupTypeId: Record<string, CommerceLookupValueDto[]>;
};

export async function listCommerceLookupTypes(): Promise<CommerceLookupTypeDto[]> {
  const res = await fetch(`${BASE}/api/v1/lookups/types`, {
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as CommerceLookupTypeDto[];
}

export async function listCommerceLookupValues(lookupTypeId: string): Promise<CommerceLookupValueDto[]> {
  const res = await fetch(
    `${BASE}/api/v1/lookups/types/${encodeURIComponent(commerceLookupTypeIdForTypePath(lookupTypeId))}/values`,
    { cache: "no-store", headers: commerceTenantHeaders() }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Array<Partial<CommerceLookupValueDto> & { id: string; lookupTypeId: string }>;
  return raw.map((v) => parseCommerceLookupValueFromApi(v));
}

export async function getCommerceLookupBundle(): Promise<CommerceLookupBundleDto> {
  const res = await fetch(`${BASE}/api/v1/lookups/bundle`, {
    cache: "no-store",
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as CommerceLookupBundleDto;
  const mapped: Record<string, CommerceLookupValueDto[]> = {};
  for (const [k, slice] of Object.entries(raw.valuesByLookupTypeId ?? {})) {
    mapped[k] = (slice ?? []).map((v) =>
      parseCommerceLookupValueFromApi(v as Partial<CommerceLookupValueDto> & { id: string; lookupTypeId: string })
    );
  }
  return { ...raw, valuesByLookupTypeId: mapped };
}

export type UpsertCommerceLookupTypeBody = {
  title: string;
  description?: string | null;
  parentLookupTypeId?: string | null;
  parentFieldLabel?: string | null;
  entryIdPrefix: string;
};

export async function upsertCommerceLookupType(
  accessToken: string,
  lookupTypeId: string,
  body: UpsertCommerceLookupTypeBody
): Promise<CommerceLookupTypeDto> {
  const res = await fetch(
    `${BASE}/api/v1/lookups/types/${encodeURIComponent(commerceLookupTypeIdForTypePath(lookupTypeId))}`,
    {
      method: "PUT",
      headers: commerceAuthorizedHeaders(accessToken),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as CommerceLookupTypeDto;
}

export async function deleteCommerceLookupType(accessToken: string, lookupTypeId: string): Promise<void> {
  const res = await fetch(
    `${BASE}/api/v1/lookups/types/${encodeURIComponent(commerceLookupTypeIdForTypePath(lookupTypeId))}`,
    { method: "DELETE", headers: commerceAuthorizedHeaders(accessToken) }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type CreateCommerceLookupValueBody = {
  code: string;
  label: string;
  sortOrder: number;
  parentValueId?: string | null;
  imageStorageKey?: string | null;
};

export async function createCommerceLookupValue(
  accessToken: string,
  lookupTypeId: string,
  body: CreateCommerceLookupValueBody
): Promise<CommerceLookupValueDto> {
  const res = await fetch(
    `${BASE}/api/v1/lookups/types/${encodeURIComponent(commerceLookupTypeIdForTypePath(lookupTypeId))}/values`,
    {
      method: "POST",
      headers: commerceAuthorizedHeaders(accessToken),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as Partial<CommerceLookupValueDto> & { id: string; lookupTypeId: string };
  return parseCommerceLookupValueFromApi(data);
}

export type UpdateCommerceLookupValueBody = {
  code: string;
  label: string;
  sortOrder: number;
  parentValueId?: string | null;
  imageStorageKey?: string | null;
  merchandisingParentId?: string | null;
};

export async function updateCommerceLookupValue(
  accessToken: string,
  valueId: string,
  body: UpdateCommerceLookupValueBody
): Promise<CommerceLookupValueDto> {
  const res = await fetch(`${BASE}/api/v1/lookups/values/${encodeURIComponent(valueId.trim())}`, {
    method: "PUT",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as Partial<CommerceLookupValueDto> & { id: string; lookupTypeId: string };
  return parseCommerceLookupValueFromApi(data);
}

export async function deleteCommerceLookupValue(accessToken: string, valueId: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/lookups/values/${encodeURIComponent(valueId.trim())}`, {
    method: "DELETE",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

/** Merchandising badges on product images (from API / `commerce.merchandising.imageIndicators`). */
export type ProductImageIndicator = {
  kind: string;
  label: string | null;
  placement: string;
};

export type CatalogProductCard = {
  id: string;
  slug: string;
  titleDisplay: string;
  heroStorageKey: string | null;
  minPriceMinor: number | null;
  currency: string | null;
  publishedAt: string | null;
  /** MRP / list price for strike-through when greater than sale (`minPriceMinor`). */
  listPriceMinor: number | null;
  /** When set with an active offer type, shown as the main price; original/MRP struck. */
  offerPriceMinor: number | null;
  offerType: string | null;
  /** Copy shown on cards with the offer pill (e.g. “Pongal 10% off”). */
  offerCardText: string | null;
  /** Corner / edge badges on card imagery. */
  imageIndicators: ProductImageIndicator[];
  /** Storefront vendor code (from commerce JSON or portal id fallback). */
  vendorCode: string | null;
  /** Vendor business / boutique display name (from commerce JSON or vendor registration profile). */
  vendorDisplayName?: string | null;
  /** Active SKU codes for this product. */
  skuCodes: string[];
  /** Commerce.Api `ProductTypeId` when returned on cards (e.g. `pt_saree`, `pt_grocery`). */
  productTypeId: string | null;
};

export type CatalogProductGalleryImage = {
  storageKey: string;
  role: string;
  sortOrder: number;
  /** When set, media is attached to this SKU (colour variant); storefront can filter angles by selected SKU. */
  skuId?: string | null;
  mimeType?: string | null;
};

export function isVideoMedia(storageKeyOrUrl: string | null | undefined, mimeType?: string | null): boolean {
  const mime = mimeType?.trim().toLowerCase() ?? "";
  if (mime.startsWith("video/")) return true;
  const key = storageKeyOrUrl?.trim() ?? "";
  return /\.(mp4|webm|mov)(?:[?#].*)?$/i.test(key);
}

export type SkuGalleryFacet = {
  skuId: string;
  skuCode: string;
  swatchStorageKey: string | null;
};

export type CatalogProductDetail = CatalogProductCard & {
  gallery: CatalogProductGalleryImage[];
  /** Angled / variant / hero / gallery roles (excludes colour swatch rail). */
  angleImages: CatalogProductGalleryImage[];
  /** Colour / swatch rail (product-level media with role color|colour|swatch). */
  colorImages: CatalogProductGalleryImage[];
  /** From commerce JSON or portal vendor id fallback. */
  vendorCode: string | null;
  /** From commerce JSON `vendor.displayName` / `businessName` when present. */
  vendorDisplayName: string | null;
  /** Primary (or first) category slug for PDP line copy. */
  primaryCategorySlug: string | null;
  /** Active SKU codes for this product (storefront). */
  skuCodes: string[];
  /** SKUs that have gallery media; when present with skuId on gallery rows, PDP uses colour → angle matrix. */
  skuGalleryFacets: SkuGalleryFacet[];
  /** Multi-line storefront product description / highlights (`commerce.description`). */
  description: string | null;
  /** Type-specific attribute map (`commerce.typeAttributes`, e.g. saree weave/zari/blouse specs). */
  typeAttributes: Record<string, string> | null;
  /** Normalized WhatsApp digits for the owning vendor (falls back to shell config if absent). */
  vendorWhatsappDigits?: string | null;
};

export type ProductEngagementComment = {
  id: string;
  authorName: string | null;
  commentText: string;
  createdAt: string;
};

export type ProductEngagement = {
  viewsCount: number;
  likesCount: number;
  dislikesCount: number;
  ratingsCount: number;
  averageRating: number;
  commentsCount: number;
  recentComments: ProductEngagementComment[];
};

export type CatalogProductsPage = {
  view: string;
  page: number;
  pageSize: number;
  totalCount: number;
  items: CatalogProductCard[];
};

export type ListCatalogProductsParams = {
  page?: number;
  pageSize?: number;
  /** published_desc (default), trending, price_desc, price_asc, title_asc */
  sort?: string;
  categoryId?: string;
  category?: string;
  includeSubtree?: boolean;
  /** Exact product slug (PDP fetch). */
  slug?: string;
  q?: string;
  sku?: string;
  vendor?: string;
  fabricType?: string;
  discount?: string;
  collection?: string;
};

function optionalMinorField(row: Record<string, unknown>, camel: string, pascal: string): number | null {
  const v = row[camel] ?? row[pascal];
  if (v == null || v === "") return null;
  if (typeof v === "bigint") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function optionalStringField(row: Record<string, unknown>, camel: string, pascal: string): string | null {
  const v = row[camel] ?? row[pascal];
  if (v == null || v === "") return null;
  return typeof v === "string" ? v : String(v);
}

function normalizeImageIndicators(raw: unknown): ProductImageIndicator[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductImageIndicator[] = [];
  for (const el of raw) {
    if (el == null || typeof el !== "object") continue;
    const o = el as Record<string, unknown>;
    const kind = String(o.kind ?? o.Kind ?? "tag").trim() || "tag";
    const labelRaw = o.label ?? o.Label;
    const label =
      labelRaw == null || labelRaw === ""
        ? null
        : typeof labelRaw === "string"
          ? labelRaw.trim() || null
          : String(labelRaw).trim() || null;
    const placement = String(o.placement ?? o.Placement ?? "top-start").trim() || "top-start";
    out.push({ kind, label, placement });
  }
  return out;
}

export function normalizeCatalogProductCard(row: Record<string, unknown>): CatalogProductCard {
  const hero = row.heroStorageKey ?? row.HeroStorageKey;
  const heroStr =
    hero == null || hero === ""
      ? null
      : typeof hero === "string"
        ? hero
        : String(hero);
  return {
    id: String(row.id ?? row.Id ?? ""),
    slug: String(row.slug ?? row.Slug ?? ""),
    titleDisplay: String(row.titleDisplay ?? row.TitleDisplay ?? ""),
    heroStorageKey: heroStr,
    minPriceMinor:
      row.minPriceMinor != null || row.MinPriceMinor != null
        ? Number(row.minPriceMinor ?? row.MinPriceMinor)
        : null,
    currency: (row.currency ?? row.Currency) == null ? null : String(row.currency ?? row.Currency),
    publishedAt: (row.publishedAt ?? row.PublishedAt) == null ? null : String(row.publishedAt ?? row.PublishedAt),
    listPriceMinor: optionalMinorField(row, "listPriceMinor", "ListPriceMinor"),
    offerPriceMinor: optionalMinorField(row, "offerPriceMinor", "OfferPriceMinor"),
    offerType: optionalStringField(row, "offerType", "OfferType"),
    offerCardText: optionalStringField(row, "offerCardText", "OfferCardText"),
    imageIndicators: normalizeImageIndicators(row.imageIndicators ?? row.ImageIndicators),
    vendorCode: optionalStringField(row, "vendorCode", "VendorCode"),
    vendorDisplayName: optionalStringField(row, "vendorDisplayName", "VendorDisplayName"),
    skuCodes: normalizeSkuCodes(row.skuCodes ?? row.SkuCodes),
    productTypeId: optionalStringField(row, "productTypeId", "ProductTypeId"),
  };
}

function normalizeGalleryImage(row: Record<string, unknown>): CatalogProductGalleryImage {
  const skuRaw = row.skuId ?? row.SkuId;
  const skuId =
    skuRaw == null || skuRaw === ""
      ? null
      : typeof skuRaw === "string"
        ? skuRaw.trim() || null
        : String(skuRaw).trim() || null;
  return {
    storageKey: String(row.storageKey ?? row.StorageKey ?? ""),
    role: String(row.role ?? row.Role ?? ""),
    sortOrder: Number(row.sortOrder ?? row.SortOrder ?? 0),
    skuId,
    mimeType: optionalStringField(row, "mimeType", "MimeType"),
  };
}

function isColorGalleryRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  return r === "color" || r === "colour" || r === "swatch";
}

/** Client-side split when API omits angleImages/colorImages (older builds or PLP fallback). */
export function splitAngleColorFromGallery(gallery: CatalogProductGalleryImage[]): {
  angleImages: CatalogProductGalleryImage[];
  colorImages: CatalogProductGalleryImage[];
} {
  const colors = gallery.filter((g) => isColorGalleryRole(g.role));
  const angles = gallery.filter((g) => !isColorGalleryRole(g.role));
  if (angles.length === 0 && colors.length > 0)
    return { angleImages: colors, colorImages: [] };
  return { angleImages: angles, colorImages: colors };
}

function normalizeGalleryArray(raw: unknown): CatalogProductGalleryImage[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[]).map((x) => normalizeGalleryImage(x));
}

function normalizeSkuGalleryFacets(raw: unknown): SkuGalleryFacet[] {
  if (!Array.isArray(raw)) return [];
  const out: SkuGalleryFacet[] = [];
  for (const el of raw) {
    if (el == null || typeof el !== "object") continue;
    const o = el as Record<string, unknown>;
    const skuId = String(o.skuId ?? o.SkuId ?? "").trim();
    if (!skuId) continue;
    const skuCode = String(o.skuCode ?? o.SkuCode ?? "").trim() || skuId;
    const sw = o.swatchStorageKey ?? o.SwatchStorageKey;
    const swatchStorageKey =
      sw == null || sw === "" ? null : typeof sw === "string" ? sw.trim() || null : String(sw).trim() || null;
    out.push({ skuId, skuCode, swatchStorageKey });
  }
  return out;
}

function normalizeSkuCodes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const el of raw) {
    if (typeof el === "string") {
      const t = el.trim();
      if (t) out.push(t);
      continue;
    }
    if (el != null && typeof el === "object") {
      const o = el as Record<string, unknown>;
      const code = o.skuCode ?? o.SkuCode;
      if (code != null && String(code).trim()) out.push(String(code).trim());
    }
  }
  return out;
}

function normalizeTypeAttributes(raw: unknown): Record<string, string> | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (t) out[k] = t;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function normalizeCatalogProductDetail(row: Record<string, unknown>): CatalogProductDetail {
  const base = normalizeCatalogProductCard(row);
  const gallery = normalizeGalleryArray(row.gallery ?? row.Gallery);
  let angleImages = normalizeGalleryArray(row.angleImages ?? row.AngleImages);
  let colorImages = normalizeGalleryArray(row.colorImages ?? row.ColorImages);

  if (gallery.length > 0 && angleImages.length === 0 && colorImages.length === 0) {
    const split = splitAngleColorFromGallery(gallery);
    angleImages = split.angleImages;
    colorImages = split.colorImages;
  }

  return {
    ...base,
    gallery,
    angleImages,
    colorImages,
    vendorCode: optionalStringField(row, "vendorCode", "VendorCode"),
    vendorDisplayName: optionalStringField(row, "vendorDisplayName", "VendorDisplayName"),
    primaryCategorySlug: optionalStringField(row, "primaryCategorySlug", "PrimaryCategorySlug"),
    skuCodes: normalizeSkuCodes(row.skuCodes ?? row.SkuCodes),
    skuGalleryFacets: normalizeSkuGalleryFacets(row.skuGalleryFacets ?? row.SkuGalleryFacets),
    description: optionalStringField(row, "description", "Description"),
    typeAttributes: normalizeTypeAttributes(row.typeAttributes ?? row.TypeAttributes),
    vendorWhatsappDigits: optionalStringField(row, "vendorWhatsappDigits", "VendorWhatsappDigits"),
  };
}

export async function getCatalogProductDetail(params: {
  slug?: string;
  id?: string;
}): Promise<CatalogProductDetail | null> {
  const slug = params.slug?.trim();
  const id = params.id?.trim();
  if (!slug && !id) throw new Error("getCatalogProductDetail: slug or id required");
  const qs = new URLSearchParams();
  if (id) qs.set("id", id);
  else if (slug) qs.set("slug", slug);
  appendStorefrontCatalogScopeParam(qs);
  const res = await fetch(`${BASE}/api/v1/catalog/product-detail?${qs}`, {
    headers: commerceTenantHeaders(),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  return normalizeCatalogProductDetail(raw);
}

export type CommerceSponsoredProductPublic = {
  id: string;
  productId: string;
  slug: string;
  titleDisplay: string;
  heroStorageKey: string | null;
  minPriceMinor: number | null;
  currency: string | null;
  label: string | null;
  sortOrder: number;
};

export type CommerceSponsoredProductAdmin = {
  id: string;
  productId: string;
  slug: string;
  titleDisplay: string;
  status: string;
  label: string | null;
  sortOrder: number;
  isActive: boolean;
};

function normalizeSponsoredPublic(o: Record<string, unknown>): CommerceSponsoredProductPublic {
  return {
    id: String(o.id ?? o.Id ?? ""),
    productId: String(o.productId ?? o.ProductId ?? ""),
    slug: String(o.slug ?? o.Slug ?? ""),
    titleDisplay: String(o.titleDisplay ?? o.TitleDisplay ?? ""),
    heroStorageKey: (o.heroStorageKey ?? o.HeroStorageKey) == null ? null : String(o.heroStorageKey ?? o.HeroStorageKey),
    minPriceMinor:
      o.minPriceMinor == null && o.MinPriceMinor == null
        ? null
        : Number(o.minPriceMinor ?? o.MinPriceMinor),
    currency: (o.currency ?? o.Currency) == null ? null : String(o.currency ?? o.Currency),
    label: (o.label ?? o.Label) == null ? null : String(o.label ?? o.Label),
    sortOrder: Number(o.sortOrder ?? o.SortOrder ?? 0),
  };
}

function normalizeSponsoredAdmin(o: Record<string, unknown>): CommerceSponsoredProductAdmin {
  return {
    id: String(o.id ?? o.Id ?? ""),
    productId: String(o.productId ?? o.ProductId ?? ""),
    slug: String(o.slug ?? o.Slug ?? ""),
    titleDisplay: String(o.titleDisplay ?? o.TitleDisplay ?? ""),
    status: String(o.status ?? o.Status ?? ""),
    label: (o.label ?? o.Label) == null ? null : String(o.label ?? o.Label),
    sortOrder: Number(o.sortOrder ?? o.SortOrder ?? 0),
    isActive: Boolean(o.isActive ?? o.IsActive ?? false),
  };
}

/** Storefront sponsored placements (active products only). */
export async function listCommerceSponsoredStorefront(): Promise<CommerceSponsoredProductPublic[]> {
  const res = await fetch(`${BASE}/api/v1/catalog/sponsored-products`, {
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const arr = (await res.json()) as unknown[];
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => normalizeSponsoredPublic(x as Record<string, unknown>));
}

export async function listCommerceSponsoredAdmin(accessToken: string): Promise<CommerceSponsoredProductAdmin[]> {
  const res = await fetch(`${BASE}/api/v1/admin/storefront-sponsored-products`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const arr = (await res.json()) as unknown[];
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => normalizeSponsoredAdmin(x as Record<string, unknown>));
}

export async function createCommerceSponsoredAdmin(
  accessToken: string,
  body: { productId: string; label?: string; sortOrder?: number; isActive?: boolean }
): Promise<CommerceSponsoredProductAdmin> {
  const res = await fetch(`${BASE}/api/v1/admin/storefront-sponsored-products`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify({
      productId: body.productId.trim(),
      label: body.label?.trim() || undefined,
      sortOrder: body.sortOrder ?? 0,
      isActive: body.isActive,
    }),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return normalizeSponsoredAdmin((await res.json()) as Record<string, unknown>);
}

export async function updateCommerceSponsoredAdmin(
  accessToken: string,
  sponsoredId: string,
  body: { label?: string | null; sortOrder?: number; isActive?: boolean }
): Promise<CommerceSponsoredProductAdmin> {
  const res = await fetch(
    `${BASE}/api/v1/admin/storefront-sponsored-products/${encodeURIComponent(sponsoredId.trim())}`,
    {
      method: "PUT",
      headers: commerceAuthorizedHeaders(accessToken),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return normalizeSponsoredAdmin((await res.json()) as Record<string, unknown>);
}

export async function deleteCommerceSponsoredAdmin(accessToken: string, sponsoredId: string): Promise<void> {
  const res = await fetch(
    `${BASE}/api/v1/admin/storefront-sponsored-products/${encodeURIComponent(sponsoredId.trim())}`,
    { method: "DELETE", headers: commerceAuthorizedHeaders(accessToken) }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type CommercePortalUserDirectoryRow = {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  loginDisabled: boolean;
  businessName?: string;
  vendorCode?: string;
};

function normalizePortalUserDirectoryRow(o: Record<string, unknown>): CommercePortalUserDirectoryRow {
  const biz = typeof o.businessName === "string" ? o.businessName : typeof o.BusinessName === "string" ? o.BusinessName : undefined;
  const code = typeof o.vendorCode === "string" ? o.vendorCode : typeof o.VendorCode === "string" ? o.VendorCode : undefined;
  return {
    id: String(o.id ?? o.Id ?? ""),
    email: String(o.email ?? o.Email ?? ""),
    role: String(o.role ?? o.Role ?? ""),
    createdAt: String(o.createdAt ?? o.CreatedAt ?? ""),
    loginDisabled: Boolean(o.loginDisabled ?? o.LoginDisabled ?? false),
    businessName: biz?.trim() || undefined,
    vendorCode: code?.trim() || undefined,
  };
}

/** Admin directory: portal accounts for the tenant (filter by role). */
export async function listAdminPortalUsers(
  accessToken: string,
  params?: { role?: "vendor" | "shopper" | "admin" }
): Promise<CommercePortalUserDirectoryRow[]> {
  const qs = new URLSearchParams();
  if (params?.role) qs.set("role", params.role);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(`${BASE}/api/v1/admin/portal-users${suffix}`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const arr = (await res.json()) as unknown[];
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => normalizePortalUserDirectoryRow(x as Record<string, unknown>));
}

/** Admin: enable or disable password login for a portal user (not yourself). */
export async function patchAdminPortalUserLogin(
  accessToken: string,
  userId: string,
  loginDisabled: boolean
): Promise<CommercePortalUserDirectoryRow> {
  const res = await fetch(`${BASE}/api/v1/admin/portal-users/${encodeURIComponent(userId.trim())}`, {
    method: "PATCH",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify({ loginDisabled }),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return normalizePortalUserDirectoryRow((await res.json()) as Record<string, unknown>);
}

/**
 * PDP loader: prefers `GET /catalog/product-detail`, then falls back to `GET /catalog/products?slug=…`
 * so the storefront still opens PDP when an older Commerce.Api build omits the detail route or returns 404.
 */
export async function resolveCatalogProductDetail(lookupKey: string): Promise<CatalogProductDetail | null> {
  const key = lookupKey.trim();
  if (!key) return null;

  const direct = (await getCatalogProductDetail({ slug: key })) ?? (await getCatalogProductDetail({ id: key }));
  if (direct) return direct;

  const page = await listCatalogProducts({ slug: key, pageSize: 1, page: 1 });
  const card = page.items[0];
  if (!card) return null;

  const gallery: CatalogProductGalleryImage[] =
    card.heroStorageKey != null && card.heroStorageKey.length > 0
      ? [{ storageKey: card.heroStorageKey, role: "hero", sortOrder: 0, skuId: null }]
      : [];
  const split = splitAngleColorFromGallery(gallery);

  return {
    ...card,
    gallery,
    angleImages: split.angleImages,
    colorImages: split.colorImages,
    vendorCode: card.vendorCode,
    vendorDisplayName: null,
    primaryCategorySlug: null,
    skuCodes: card.skuCodes?.length ? [...card.skuCodes] : [],
    skuGalleryFacets: [],
    description: null,
    typeAttributes: null,
  };
}

export async function getProductEngagement(productId: string): Promise<ProductEngagement> {
  const res = await fetch(`${BASE}/api/v1/catalog/products/${encodeURIComponent(productId.trim())}/engagement`, {
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  const recentRaw = raw.recentComments ?? raw.RecentComments;
  return {
    viewsCount: Number(raw.viewsCount ?? raw.ViewsCount ?? 0),
    likesCount: Number(raw.likesCount ?? raw.LikesCount ?? 0),
    dislikesCount: Number(raw.dislikesCount ?? raw.DislikesCount ?? 0),
    ratingsCount: Number(raw.ratingsCount ?? raw.RatingsCount ?? 0),
    averageRating: Number(raw.averageRating ?? raw.AverageRating ?? 0),
    commentsCount: Number(raw.commentsCount ?? raw.CommentsCount ?? 0),
    recentComments: Array.isArray(recentRaw)
      ? recentRaw.map((c: unknown) => {
          const o = c as Record<string, unknown>;
          return {
            id: String(o.id ?? o.Id ?? ""),
            authorName: (o.authorName ?? o.AuthorName) == null ? null : String(o.authorName ?? o.AuthorName),
            commentText: String(o.commentText ?? o.CommentText ?? ""),
            createdAt: String(o.createdAt ?? o.CreatedAt ?? ""),
          };
        })
      : [],
  };
}

export async function trackProductView(productId: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/catalog/products/${encodeURIComponent(productId.trim())}/view`, {
    method: "POST",
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function incrementProductLike(productId: string, accessToken?: string | null): Promise<void> {
  const headers: HeadersInit = accessToken
    ? commerceAuthorizedHeaders(accessToken)
    : commerceTenantHeaders();
  const res = await fetch(`${BASE}/api/v1/catalog/products/${encodeURIComponent(productId.trim())}/like`, {
    method: "POST",
    headers,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function incrementProductDislike(productId: string, accessToken?: string | null): Promise<void> {
  const headers: HeadersInit = accessToken
    ? commerceAuthorizedHeaders(accessToken)
    : commerceTenantHeaders();
  const res = await fetch(`${BASE}/api/v1/catalog/products/${encodeURIComponent(productId.trim())}/dislike`, {
    method: "POST",
    headers,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function addProductRating(params: {
  productId: string;
  score: number;
  authorName?: string;
  commentText?: string;
  accessToken?: string | null;
}): Promise<void> {
  const headers: HeadersInit = params.accessToken
    ? commerceAuthorizedHeaders(params.accessToken)
    : { ...commerceTenantHeaders(), "Content-Type": "application/json" };
  const res = await fetch(
    `${BASE}/api/v1/catalog/products/${encodeURIComponent(params.productId.trim())}/ratings`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        score: params.score,
        authorName: params.authorName?.trim() || undefined,
        commentText: params.commentText?.trim() || undefined,
      }),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function addProductComment(params: {
  productId: string;
  commentText: string;
  authorName?: string;
  accessToken?: string | null;
}): Promise<void> {
  const headers: HeadersInit = params.accessToken
    ? commerceAuthorizedHeaders(params.accessToken)
    : { ...commerceTenantHeaders(), "Content-Type": "application/json" };
  const res = await fetch(
    `${BASE}/api/v1/catalog/products/${encodeURIComponent(params.productId.trim())}/comments`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        commentText: params.commentText.trim(),
        authorName: params.authorName?.trim() || undefined,
      }),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type ServerCartLineDto = {
  lineId: string;
  productId: string;
  slug: string;
  titleDisplay: string;
  skuId: string | null;
  skuCode: string | null;
  quantity: number;
  unitPriceMinor: number | null;
  currency: string | null;
  heroStorageKey: string | null;
  vendorCode: string | null;
};

export async function getServerCart(accessToken: string): Promise<ServerCartLineDto[]> {
  const res = await fetch(`${BASE}/api/v1/cart`, {
    cache: "no-store",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as { lines?: ServerCartLineDto[] };
  return Array.isArray(raw.lines) ? raw.lines : [];
}

export async function upsertServerCartLine(
  accessToken: string,
  body: { productId: string; skuId?: string | null; quantity: number }
): Promise<ServerCartLineDto[]> {
  const res = await fetch(`${BASE}/api/v1/cart/lines`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as { lines?: ServerCartLineDto[] };
  return Array.isArray(raw.lines) ? raw.lines : [];
}

export async function setServerCartLineQuantity(
  accessToken: string,
  lineId: string,
  quantity: number
): Promise<ServerCartLineDto[]> {
  const res = await fetch(`${BASE}/api/v1/cart/lines/${encodeURIComponent(lineId)}`, {
    method: "PATCH",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify({ quantity }),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as { lines?: ServerCartLineDto[] };
  return Array.isArray(raw.lines) ? raw.lines : [];
}

export async function removeServerCartLine(accessToken: string, lineId: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/cart/lines/${encodeURIComponent(lineId)}`, {
    method: "DELETE",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok && res.status !== 204) throw new Error(await readCommerceErrorMessage(res));
}

export async function clearServerCart(accessToken: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/cart`, {
    method: "DELETE",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok && res.status !== 204) throw new Error(await readCommerceErrorMessage(res));
}

export async function listCatalogProducts(params?: ListCatalogProductsParams): Promise<CatalogProductsPage> {
  const qs = new URLSearchParams();
  qs.set("view", "card");
  appendStorefrontCatalogScopeParam(qs);
  if (params?.page != null) qs.set("page", String(params.page));
  if (params?.pageSize != null) qs.set("pageSize", String(params.pageSize));
  if (params?.sort?.trim()) qs.set("sort", params.sort.trim());
  if (params?.categoryId?.trim()) qs.set("categoryId", params.categoryId.trim());
  if (params?.category?.trim()) qs.set("category", params.category.trim());
  if (params?.includeSubtree) qs.set("includeSubtree", "true");
  if (params?.slug?.trim()) qs.set("slug", params.slug.trim());
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.sku?.trim()) qs.set("sku", params.sku.trim());
  if (params?.vendor?.trim()) qs.set("vendor", params.vendor.trim());
  if (params?.fabricType?.trim()) qs.set("fabricType", params.fabricType.trim());
  if (params?.discount?.trim()) qs.set("discount", params.discount.trim());
  if (params?.collection?.trim()) qs.set("collection", params.collection.trim());
  const res = await fetch(`${BASE}/api/v1/catalog/products?${qs}`, {
    cache: "no-store",
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  const itemsRaw = raw.items ?? raw.Items;
  const items: CatalogProductCard[] = Array.isArray(itemsRaw)
    ? (itemsRaw as Record<string, unknown>[]).map(normalizeCatalogProductCard)
    : [];
  return {
    view: String(raw.view ?? raw.View ?? "card"),
    page: Number(raw.page ?? raw.Page ?? 1),
    pageSize: Number(raw.pageSize ?? raw.PageSize ?? 0),
    totalCount: Number(raw.totalCount ?? raw.TotalCount ?? 0),
    items,
  };
}

export type VendorProductListItem = {
  id: string;
  slug: string;
  titleDisplay: string;
  status: string;
  heroStorageKey: string | null;
  minPriceMinor: number | null;
  currency: string | null;
  publishedAt: string | null;
  listPriceMinor: number | null;
  offerPriceMinor: number | null;
  offerType: string | null;
  offerCardText: string | null;
  imageIndicators: ProductImageIndicator[];
  vendorCode: string | null;
  skuCodes: string[];
};

export type VendorProductsPage = {
  page: number;
  pageSize: number;
  totalCount: number;
  items: VendorProductListItem[];
};

function normalizeVendorListItem(row: Record<string, unknown>): VendorProductListItem {
  const hero = row.heroStorageKey ?? row.HeroStorageKey;
  const heroStr =
    hero == null || hero === "" ? null : typeof hero === "string" ? hero : String(hero);
  return {
    id: String(row.id ?? row.Id ?? ""),
    slug: String(row.slug ?? row.Slug ?? ""),
    titleDisplay: String(row.titleDisplay ?? row.TitleDisplay ?? ""),
    status: String(row.status ?? row.Status ?? ""),
    heroStorageKey: heroStr,
    minPriceMinor:
      row.minPriceMinor != null || row.MinPriceMinor != null
        ? Number(row.minPriceMinor ?? row.MinPriceMinor)
        : null,
    currency: (row.currency ?? row.Currency) == null ? null : String(row.currency ?? row.Currency),
    publishedAt: (row.publishedAt ?? row.PublishedAt) == null ? null : String(row.publishedAt ?? row.PublishedAt),
    listPriceMinor: optionalMinorField(row, "listPriceMinor", "ListPriceMinor"),
    offerPriceMinor: optionalMinorField(row, "offerPriceMinor", "OfferPriceMinor"),
    offerType: optionalStringField(row, "offerType", "OfferType"),
    offerCardText: optionalStringField(row, "offerCardText", "OfferCardText"),
    imageIndicators: normalizeImageIndicators(row.imageIndicators ?? row.ImageIndicators),
    vendorCode: optionalStringField(row, "vendorCode", "VendorCode"),
    vendorDisplayName: optionalStringField(row, "vendorDisplayName", "VendorDisplayName"),
    skuCodes: normalizeSkuCodes(row.skuCodes ?? row.SkuCodes),
  };
}

export async function listVendorProducts(
  accessToken: string,
  page = 1,
  pageSize = 48
): Promise<VendorProductsPage> {
  const q = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  const res = await fetch(`${BASE}/api/v1/vendor/products?${q}`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  const itemsRaw = raw.items ?? raw.Items;
  const items: VendorProductListItem[] = Array.isArray(itemsRaw)
    ? (itemsRaw as Record<string, unknown>[]).map(normalizeVendorListItem)
    : [];
  return {
    page: Number(raw.page ?? raw.Page ?? 1),
    pageSize: Number(raw.pageSize ?? raw.PageSize ?? 0),
    totalCount: Number(raw.totalCount ?? raw.TotalCount ?? 0),
    items,
  };
}

export type VendorProductDetail = {
  id: string;
  slug: string;
  titleDisplay: string;
  status: string;
  publishedAt: string | null;
  heroStorageKey: string | null;
  minPriceMinor: number | null;
  currency: string | null;
  primaryCategoryId: string | null;
};

export async function getVendorProduct(
  accessToken: string,
  productId: string
): Promise<VendorProductDetail> {
  const res = await fetch(`${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as VendorProductDetail;
}

/** Same payload as public catalog product-detail, including angle/colour gallery split (drafts allowed for owner). */
export async function getVendorProductStorefrontDetail(
  accessToken: string,
  productId: string
): Promise<CatalogProductDetail | null> {
  const res = await fetch(
    `${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}/storefront`,
    {
      headers: commerceAuthorizedHeaders(accessToken),
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  return normalizeCatalogProductDetail(raw);
}

export type VendorProductWrite = {
  title: string;
  slug?: string;
  status: "draft" | "active";
  categoryId?: string;
  productTypeId?: string;
  minPriceMinor?: number | null;
  currency?: string;
};

export async function createVendorProduct(
  accessToken: string,
  body: VendorProductWrite
): Promise<{ id: string }> {
  const res = await fetch(`${BASE}/api/v1/vendor/products`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as Record<string, unknown>;
  const idRaw = data.id ?? data.Id;
  const id = typeof idRaw === "string" && idRaw.trim().length > 0 ? idRaw.trim() : "";
  if (id) return { id };
  const loc = res.headers.get("Location") ?? "";
  const m = /\/vendor\/products\/([^/?#]+)/.exec(loc);
  if (m?.[1]) return { id: decodeURIComponent(m[1]) };
  throw new Error("Create succeeded but no product id returned.");
}

export async function updateVendorProduct(
  accessToken: string,
  productId: string,
  body: Partial<VendorProductWrite> & { categoryId?: string }
): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}`, {
    method: "PUT",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function deleteVendorProduct(accessToken: string, productId: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}`, {
    method: "DELETE",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type VendorWorkspaceSku = {
  id: string;
  skuCode: string;
  barcode: string | null;
  status: string;
  listPriceMinor: number | null;
  compareAtPriceMinor: number | null;
};

export type VendorWorkspaceMedia = {
  id: string;
  mediaAssetId: string;
  /** When set, image applies to this SKU only; when null/undefined, product-level. */
  skuId?: string | null;
  role: string;
  sortOrder: number;
  storageKey: string;
  mimeType: string;
};

export type VendorWorkspaceInventory = {
  id: string;
  skuId: string;
  locationId: string;
  code: string;
  name: string;
  onHand: number;
  reserved: number;
};

export type VendorWorkspaceLocation = {
  id: string;
  code: string;
  name: string;
  type: string;
};

export type VendorProductWorkspace = {
  core: Record<string, unknown>;
  collections: { idsCsv?: string };
  attributes: Record<string, string>;
  commerce: Record<string, unknown>;
  skus: VendorWorkspaceSku[];
  media: VendorWorkspaceMedia[];
  inventory: VendorWorkspaceInventory[];
  locations: VendorWorkspaceLocation[];
};

function normalizeVendorWorkspacePayload(data: Record<string, unknown>): VendorProductWorkspace {
  const mediaRaw = data.media;
  const media: VendorWorkspaceMedia[] = Array.isArray(mediaRaw)
    ? mediaRaw.map((row: unknown) => {
        const r = row as Record<string, unknown>;
        const skuVal = r.skuId ?? r.SkuId;
        return {
          id: String(r.id ?? r.Id ?? ""),
          mediaAssetId: String(r.mediaAssetId ?? r.MediaAssetId ?? ""),
          skuId: skuVal == null || skuVal === "" ? null : String(skuVal),
          role: String(r.role ?? r.Role ?? ""),
          sortOrder: Number(r.sortOrder ?? r.SortOrder ?? 0),
          storageKey: String(r.storageKey ?? r.StorageKey ?? ""),
          mimeType: String(r.mimeType ?? r.MimeType ?? ""),
        };
      })
    : [];

  return { ...(data as Omit<VendorProductWorkspace, "media">), media };
}

export async function getVendorProductWorkspace(
  accessToken: string,
  productId: string
): Promise<VendorProductWorkspace> {
  const res = await fetch(
    `${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}/workspace`,
    { headers: commerceAuthorizedHeaders(accessToken) }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as Record<string, unknown>;
  return normalizeVendorWorkspacePayload(raw);
}

export type VendorWorkspacePut = {
  core?: Record<string, unknown>;
  commercePatch?: Record<string, unknown>;
  collectionIds?: string[];
  attributes?: Record<string, string>;
  skus?: Array<{
    id?: string;
    skuCode?: string;
    barcode?: string;
    status?: string;
    listPriceMinor?: number | null;
    compareAtPriceMinor?: number | null;
  }>;
  inventory?: Array<{
    skuId?: string;
    locationId?: string;
    onHand: number;
    reserved?: number;
  }>;
};

export async function putVendorProductWorkspace(
  accessToken: string,
  productId: string,
  body: VendorWorkspacePut
): Promise<void> {
  const res = await fetch(
    `${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}/workspace`,
    {
      method: "PUT",
      headers: commerceAuthorizedHeaders(accessToken),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type CatalogCollectionItem = {
  id: string;
  slug: string;
  title: string;
  channel?: string | null;
};

export async function listCatalogCollections(): Promise<CatalogCollectionItem[]> {
  const res = await fetch(`${BASE}/api/v1/catalog/collections`, {
    cache: "no-store",
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const raw = (await res.json()) as unknown;
  if (!Array.isArray(raw)) return [];
  return raw.map((row: unknown) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id ?? r.Id ?? ""),
      slug: String(r.slug ?? r.Slug ?? ""),
      title: String(r.title ?? r.Title ?? ""),
      channel: optionalStringField(r, "channel", "Channel"),
    };
  });
}

export async function createVendorCollection(
  accessToken: string,
  input: { title: string; slug?: string; channel?: string }
): Promise<CatalogCollectionItem> {
  const res = await fetch(`${BASE}/api/v1/vendor/collections`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const r = (await res.json()) as Record<string, unknown>;
  return {
    id: String(r.id ?? r.Id ?? ""),
    slug: String(r.slug ?? r.Slug ?? ""),
    title: String(r.title ?? r.Title ?? ""),
    channel: optionalStringField(r, "channel", "Channel"),
  };
}

/** Removes one gallery / variant image link from the product (does not delete the blob if reused elsewhere). */
export async function deleteVendorProductWorkspaceMedia(
  accessToken: string,
  productId: string,
  productMediaId: string
): Promise<void> {
  const res = await fetch(
    `${BASE}/api/v1/vendor/products/${encodeURIComponent(productId)}/workspace/media/${encodeURIComponent(productMediaId)}`,
    { method: "DELETE", headers: commerceAuthorizedHeaders(accessToken) }
  );
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export type UploadProductMediaResult = {
  id: string;
  storageKey: string;
  publicUrl: string;
};

/** Multipart upload; links to product (and optional SKU). Requires vendor JWT and product ownership. */
export async function uploadVendorProductMedia(
  accessToken: string,
  productId: string,
  file: File,
  options?: { role?: string; skuId?: string | null }
): Promise<UploadProductMediaResult> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("productId", productId);
  const role = options?.role?.trim();
  if (role) fd.append("role", role);
  const sid = options?.skuId?.trim();
  if (sid) fd.append("skuId", sid);

  const headers: HeadersInit = {
    Accept: "application/json",
    "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID,
    Authorization: `Bearer ${accessToken}`,
  };

  const res = await fetch(`${BASE}/api/v1/media/assets`, {
    method: "POST",
    headers,
    body: fd,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as {
    id?: string;
    storageKey?: string;
    PublicUrl?: string;
    publicUrl?: string;
  };
  const id = data.id ?? "";
  const storageKey = data.storageKey ?? "";
  const publicUrl = data.publicUrl ?? data.PublicUrl ?? `/media/${storageKey}`;
  if (!id || !storageKey) throw new Error("Upload succeeded but response was incomplete.");
  return { id, storageKey, publicUrl };
}

/**
 * Uploads an image to tenant media storage without attaching it to a product.
 * The API returns a **storage key** (e.g. `t1/202605/abc….jpg`); storefront URLs use `/media/{storageKey}`.
 * Requires a JWT for **vendor** or **admin** (not shopper).
 */
export async function uploadTenantMediaAsset(accessToken: string, file: File): Promise<UploadProductMediaResult> {
  const fd = new FormData();
  fd.append("file", file);

  const headers: HeadersInit = {
    Accept: "application/json",
    "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID,
    Authorization: `Bearer ${accessToken}`,
  };

  const res = await fetch(`${BASE}/api/v1/media/assets`, {
    method: "POST",
    headers,
    body: fd,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as {
    id?: string;
    storageKey?: string;
    PublicUrl?: string;
    publicUrl?: string;
  };
  const id = data.id ?? "";
  const storageKey = data.storageKey ?? "";
  const publicUrl = data.publicUrl ?? data.PublicUrl ?? `/media/${storageKey}`;
  if (!id || !storageKey) throw new Error("Upload succeeded but response was incomplete.");
  return { id, storageKey, publicUrl };
}

/** Backend URL for user-visible error strings. */
const apiTargetLabel = BASE;

function isRemoteCommerceApiBase(): boolean {
  const b = BASE.trim().toLowerCase();
  return (
    b.startsWith("https://") && !b.includes("localhost") && !b.includes("127.0.0.1")
  );
}

/** User-visible message for fetch / JSON failures against Commerce.Api */
export function formatCommerceApiError(error: unknown): string {
  if (error instanceof TypeError && /fetch|network|failed/i.test(String(error.message))) {
    if (isRemoteCommerceApiBase()) {
      const onLocalVite =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
      return [
        `Cannot reach Commerce.Api (${apiTargetLabel}).`,
        "1) Open your API `/health` in a browser — you should see a small JSON body with status ok. If not, fix the App Service (Azure Portal → Log stream: database connection, migrations, startup errors).",
        "2) Confirm **CORS** on Commerce.Api allows this storefront origin (`https://…azurestaticapps.net`).",
        onLocalVite
          ? "3) **Local Vite dev:** remove `VITE_COMMERCE_API_URL` from `.env` so requests use the Vite proxy to localhost:5055, or add your dev origin (e.g. http://localhost:5175) to Commerce.Api CORS on Azure."
          : "3) After changing the API URL, **redeploy** the storefront so `VITE_COMMERCE_API_URL` in GitHub Actions secrets matches production.",
      ].join(" ");
    }
    return [
      `Cannot reach Commerce.Api (${apiTargetLabel}).`,
      "1) Start **Docker Desktop**.",
      "2) From repo root: `npm run docker:commerce-db` (or `docker compose -f services/commerce-api/docker-compose.yml up -d`).",
      "3) Start API: `npm run api:commerce:exec` (or `npm run api:commerce` if that works on your machine).",
      "4) Refresh this app. Optional: set `VITE_COMMERCE_API_URL` in `.env` if the API is not on localhost:5055.",
    ].join(" ");
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export interface WhatsAppIngestionSource {
  id: string;
  label: string;
  sourceType: "group" | "direct_sender";
  sourceKey: string;
  vendorPortalUserId: string;
  defaultCategoryId?: string | null;
  defaultStatus: "draft" | "active";
  priceMarkupFlatMinor: number;
  priceMarkupPercent: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppIngestionLog {
  id: string;
  sourceId?: string | null;
  sourceType: string;
  sourceKey: string;
  senderPhone?: string | null;
  rawText?: string | null;
  mediaCount: number;
  productId?: string | null;
  status: string;
  errorMessage?: string | null;
  createdAt: string;
}

export async function listWhatsAppSources(accessToken: string): Promise<WhatsAppIngestionSource[]> {
  const res = await fetch(`${BASE}/api/v1/admin/whatsapp-sources`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as WhatsAppIngestionSource[];
  return Array.isArray(data) ? data : [];
}

export async function upsertWhatsAppSource(
  accessToken: string,
  body: {
    id?: string;
    label: string;
    sourceType: "group" | "direct_sender";
    sourceKey: string;
    vendorPortalUserId: string;
    defaultCategoryId?: string | null;
    defaultStatus: "draft" | "active";
    priceMarkupFlatMinor: number;
    priceMarkupPercent: number;
    enabled: boolean;
  }
): Promise<WhatsAppIngestionSource> {
  const res = await fetch(`${BASE}/api/v1/admin/whatsapp-sources`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as WhatsAppIngestionSource;
}

export async function deleteWhatsAppSource(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/admin/whatsapp-sources/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function listWhatsAppLogs(accessToken: string): Promise<WhatsAppIngestionLog[]> {
  const res = await fetch(`${BASE}/api/v1/admin/whatsapp-logs`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  const data = (await res.json()) as WhatsAppIngestionLog[];
  return Array.isArray(data) ? data : [];
}

export async function testWhatsAppIngest(
  accessToken: string,
  payload: {
    sourceType: "group" | "direct_sender";
    sourceKey: string;
    senderPhone?: string;
    text: string;
    files: File[];
  }
): Promise<{ status: string; productId?: string; slug?: string; title?: string; error?: string }> {
  const form = new FormData();
  form.append("sourceType", payload.sourceType);
  form.append("sourceKey", payload.sourceKey);
  if (payload.senderPhone) form.append("senderPhone", payload.senderPhone);
  form.append("text", payload.text);
  for (const file of payload.files) {
    form.append("files", file);
  }
  const res = await fetch(`${BASE}/api/v1/webhooks/whatsapp/ingest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as {
    status: string;
    productId?: string;
    slug?: string;
    title?: string;
    error?: string;
  };
}

export interface PreferenceSchemaField {
  key: string;
  label: string;
  type: "select" | "multi" | "text";
  options?: Array<{ value: string; label: string }>;
}

export interface RecommendationItem {
  productId: string;
  slug: string;
  title: string;
  minPriceMinor?: number | null;
  currency: string;
  primaryImageUrl?: string | null;
  score: number;
  reasons: string[];
}

export interface ForYouResponse {
  enabled: boolean;
  applicationType: string;
  hasPreferences: boolean;
  activeOccasions: string[];
  items: RecommendationItem[];
}

export async function getRecommendationSchema(appType = "sarees"): Promise<{
  applicationType: string;
  enabled: boolean;
  schema: PreferenceSchemaField[];
}> {
  const res = await fetch(`${BASE}/api/v1/recommendations/config?appType=${encodeURIComponent(appType)}`, {
    headers: commerceTenantHeaders(),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as {
    applicationType: string;
    enabled: boolean;
    schema: PreferenceSchemaField[];
  };
}

export async function getVisitorPreferences(
  accessToken: string,
  appType = "sarees"
): Promise<{
  applicationType: string;
  preferences: Record<string, string | string[]>;
  dislikes: string[];
  updatedAt?: string | null;
}> {
  const res = await fetch(`${BASE}/api/v1/visitor/preferences?appType=${encodeURIComponent(appType)}`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as {
    applicationType: string;
    preferences: Record<string, string | string[]>;
    dislikes: string[];
    updatedAt?: string | null;
  };
}

export async function saveVisitorPreferences(
  accessToken: string,
  payload: {
    applicationType?: string;
    preferences: Record<string, string | string[]>;
    dislikes?: string[];
  }
): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/visitor/preferences`, {
    method: "PUT",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify({
      applicationType: payload.applicationType ?? "sarees",
      preferences: payload.preferences,
      dislikes: payload.dislikes ?? [],
    }),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function recordVisitorEvent(
  payload: {
    applicationType?: string;
    productId: string;
    eventType: "view" | "like" | "dislike" | "cart" | "purchase";
    visitorKey?: string;
    region?: string;
  },
  accessToken?: string | null
): Promise<void> {
  const headers: HeadersInit = accessToken
    ? commerceAuthorizedHeaders(accessToken)
    : { ...commerceTenantHeaders(), "Content-Type": "application/json" };
  await fetch(`${BASE}/api/v1/visitor/events`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      applicationType: payload.applicationType ?? "sarees",
      productId: payload.productId,
      eventType: payload.eventType,
      visitorKey: payload.visitorKey,
      region: payload.region,
    }),
  }).catch(() => undefined);
}

export async function getForYouRecommendations(
  params?: { appType?: string; visitorKey?: string; region?: string; limit?: number },
  accessToken?: string | null
): Promise<ForYouResponse> {
  const qs = new URLSearchParams();
  if (params?.appType) qs.set("appType", params.appType);
  if (params?.visitorKey) qs.set("visitorKey", params.visitorKey);
  if (params?.region) qs.set("region", params.region);
  if (params?.limit) qs.set("limit", String(params.limit));
  const headers: HeadersInit = accessToken
    ? commerceAuthorizedHeaders(accessToken)
    : { ...commerceTenantHeaders(), "Content-Type": "application/json" };
  const res = await fetch(`${BASE}/api/v1/recommendations/for-you?${qs.toString()}`, { headers });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as ForYouResponse;
}

export async function askStyleFinder(
  payload: { applicationType?: string; query: string; limit?: number },
  accessToken?: string | null
): Promise<{ query: string; summary: string; items: RecommendationItem[] }> {
  const headers: HeadersInit = accessToken
    ? commerceAuthorizedHeaders(accessToken)
    : { ...commerceTenantHeaders(), "Content-Type": "application/json" };
  const res = await fetch(`${BASE}/api/v1/recommendations/stylist-query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      applicationType: payload.applicationType ?? "sarees",
      query: payload.query,
      limit: payload.limit ?? 8,
    }),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as { query: string; summary: string; items: RecommendationItem[] };
}

export async function getAdminRecommendationConfig(
  accessToken: string,
  appType = "sarees"
): Promise<{
  id: string;
  applicationType: string;
  enabled: boolean;
  schemaJson: string;
  rulesJson: string;
  updatedAt: string;
}> {
  const res = await fetch(`${BASE}/api/v1/admin/recommendations/config?appType=${encodeURIComponent(appType)}`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as {
    id: string;
    applicationType: string;
    enabled: boolean;
    schemaJson: string;
    rulesJson: string;
    updatedAt: string;
  };
}

export async function saveAdminRecommendationConfig(
  accessToken: string,
  body: { applicationType: string; enabled: boolean; schemaJson: string; rulesJson: string }
): Promise<void> {
  const res = await fetch(`${BASE}/api/v1/admin/recommendations/config`, {
    method: "PUT",
    headers: commerceAuthorizedHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
}

export async function getAiTaggerStatus(accessToken: string): Promise<{
  provider: string;
  totalActive: number;
  taggedCount: number;
}> {
  const res = await fetch(`${BASE}/api/v1/admin/recommendations/ai-status`, {
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as { provider: string; totalActive: number; taggedCount: number };
}

export async function runAiTagAll(
  accessToken: string,
  force = false
): Promise<{ provider: string; processed: number; totalChecked: number }> {
  const res = await fetch(`${BASE}/api/v1/admin/recommendations/ai-tag-all?force=${force ? "true" : "false"}`, {
    method: "POST",
    headers: commerceAuthorizedHeaders(accessToken),
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as { provider: string; processed: number; totalChecked: number };
}

export async function tryOnSaree(
  productId: string,
  selfieFile: File,
  accessToken?: string | null,
  storageKey?: string | null
): Promise<{ model: string; imageDataUrl: string }> {
  const form = new FormData();
  form.append("productId", productId);
  if (storageKey) form.append("storageKey", storageKey);
  form.append("selfie", selfieFile);
  const headers: HeadersInit = {
    "X-Tenant-Id": DEFAULT_COMMERCE_TENANT_ID,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };
  const res = await fetch(`${BASE}/api/v1/recommendations/try-on`, {
    method: "POST",
    headers,
    body: form,
  });
  if (!res.ok) throw new Error(await readCommerceErrorMessage(res));
  return (await res.json()) as { model: string; imageDataUrl: string };
}
