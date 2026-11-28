import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "../auth/AuthContext.js";
import {
  clearServerCart,
  getServerCart,
  removeServerCartLine,
  setServerCartLineQuantity,
  upsertServerCartLine,
  type ServerCartLineDto,
} from "../lib/commerceApi.js";

const STORAGE_KEY = "sarees.storefront.cart.v1";
const MAX_LINES = 60;

export type CartLine = {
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

function newLineId(): string {
  return `ln_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeLine(raw: unknown): CartLine | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const productId = String(o.productId ?? o.ProductId ?? "").trim();
  if (!productId) return null;
  const qty = Math.max(1, Math.min(999, Math.floor(Number(o.quantity ?? o.Quantity ?? 1)) || 1));
  return {
    lineId: String(o.lineId ?? o.LineId ?? newLineId()),
    productId,
    slug: String(o.slug ?? o.Slug ?? ""),
    titleDisplay: String(o.titleDisplay ?? o.TitleDisplay ?? ""),
    skuId: o.skuId == null || o.skuId === "" ? null : String(o.skuId),
    skuCode: o.skuCode == null || o.skuCode === "" ? null : String(o.skuCode),
    quantity: qty,
    unitPriceMinor:
      o.unitPriceMinor != null || o.UnitPriceMinor != null
        ? Number(o.unitPriceMinor ?? o.UnitPriceMinor)
        : null,
    currency: o.currency == null ? null : String(o.currency ?? o.Currency),
    heroStorageKey: o.heroStorageKey == null ? null : String(o.heroStorageKey ?? o.HeroStorageKey),
    vendorCode: o.vendorCode == null ? null : String(o.vendorCode ?? o.VendorCode),
  };
}

function fromServerDtos(dtos: ServerCartLineDto[]): CartLine[] {
  return dtos.map((d) => ({
    lineId: d.lineId,
    productId: d.productId,
    slug: d.slug,
    titleDisplay: d.titleDisplay,
    skuId: d.skuId ?? null,
    skuCode: d.skuCode ?? null,
    quantity: d.quantity,
    unitPriceMinor: d.unitPriceMinor ?? null,
    currency: d.currency ?? null,
    heroStorageKey: d.heroStorageKey ?? null,
    vendorCode: d.vendorCode ?? null,
  }));
}

function readLines(): CartLine[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeLine).filter((x): x is CartLine => x != null);
  } catch {
    return [];
  }
}

function writeLines(lines: CartLine[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lines.slice(0, MAX_LINES)));
  } catch {
    /* quota */
  }
}

type CartContextValue = {
  lines: CartLine[];
  totalQuantity: number;
  addOrMergeLine: (input: Omit<CartLine, "lineId">) => void;
  setLineQuantity: (lineId: string, quantity: number) => void;
  removeLine: (lineId: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { auth, getAccessToken } = useAuth();
  const [lines, setLines] = useState<CartLine[]>(() => readLines());
  const syncedTokenRef = useRef<string | null>(null);

  const isShopperSignedIn = auth.status === "signedIn" && auth.role === "shopper";
  const shopperToken = isShopperSignedIn ? getAccessToken() : null;

  useEffect(() => {
    writeLines(lines);
    window.dispatchEvent(new CustomEvent("sarees-cart-changed", { detail: { count: lines.length } }));
  }, [lines]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setLines(readLines());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Hydrate and merge guest cart when signed in as shopper.
  useEffect(() => {
    if (!shopperToken) {
      syncedTokenRef.current = null;
      return;
    }
    if (syncedTokenRef.current === shopperToken) return;
    syncedTokenRef.current = shopperToken;

    let cancelled = false;
    (async () => {
      try {
        const localGuestLines = readLines().filter((l) => l.lineId.startsWith("ln_"));
        if (localGuestLines.length > 0) {
          for (const gl of localGuestLines) {
            await upsertServerCartLine(shopperToken, {
              productId: gl.productId,
              skuId: gl.skuId,
              quantity: gl.quantity,
            }).catch(() => undefined);
          }
        }
        const serverDtos = await getServerCart(shopperToken);
        if (!cancelled) {
          setLines(fromServerDtos(serverDtos));
        }
      } catch {
        /* keep local lines if API is offline */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shopperToken]);

  const totalQuantity = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  const addOrMergeLine = useCallback(
    (input: Omit<CartLine, "lineId">) => {
      setLines((prev) => {
        const skuKey = input.skuCode?.trim() || "";
        const idx = prev.findIndex(
          (l) =>
            l.productId === input.productId &&
            (l.skuCode?.trim() || "") === skuKey &&
            (l.skuId ?? "") === (input.skuId ?? "")
        );
        if (idx >= 0) {
          const next = [...prev];
          const merged = { ...next[idx]!, quantity: Math.min(999, next[idx]!.quantity + input.quantity) };
          next[idx] = merged;
          return next;
        }
        return [...prev, { ...input, lineId: newLineId() }];
      });

      if (shopperToken) {
        void upsertServerCartLine(shopperToken, {
          productId: input.productId,
          skuId: input.skuId,
          quantity: input.quantity,
        })
          .then((dtos) => setLines(fromServerDtos(dtos)))
          .catch(() => undefined);
      }
    },
    [shopperToken]
  );

  const setLineQuantity = useCallback(
    (lineId: string, quantity: number) => {
      const q = Math.max(0, Math.min(999, Math.floor(quantity)));
      setLines((prev) => {
        if (q <= 0) return prev.filter((l) => l.lineId !== lineId);
        return prev.map((l) => (l.lineId === lineId ? { ...l, quantity: q } : l));
      });
      if (shopperToken && !lineId.startsWith("ln_")) {
        void setServerCartLineQuantity(shopperToken, lineId, q)
          .then((dtos) => setLines(fromServerDtos(dtos)))
          .catch(() => undefined);
      }
    },
    [shopperToken]
  );

  const removeLine = useCallback(
    (lineId: string) => {
      setLines((prev) => prev.filter((l) => l.lineId !== lineId));
      if (shopperToken && !lineId.startsWith("ln_")) {
        void removeServerCartLine(shopperToken, lineId).catch(() => undefined);
      }
    },
    [shopperToken]
  );

  const clearCart = useCallback(() => {
    setLines([]);
    if (shopperToken) {
      void clearServerCart(shopperToken).catch(() => undefined);
    }
  }, [shopperToken]);

  const value = useMemo(
    () => ({ lines, totalQuantity, addOrMergeLine, setLineQuantity, removeLine, clearCart }),
    [lines, totalQuantity, addOrMergeLine, setLineQuantity, removeLine, clearCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const v = useContext(CartContext);
  if (!v) throw new Error("useCart must be used within CartProvider");
  return v;
}
