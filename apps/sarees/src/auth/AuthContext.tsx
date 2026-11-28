import { getAtPath } from "@webkitfxv2/core-engine";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getAuthMe } from "../lib/commerceApi.js";

export type PortalRole = "shopper" | "vendor" | "admin";

const AUTH_STORAGE = "webkitfx.auth";
const SENSITIVE_KEYS = new Set([
  "credentials",
  "password",
  "confirmPassword",
  "currentPassword",
  "newPassword",
  "resetToken",
]);

function stripSensitiveFields(input: unknown): Record<string, unknown> {
  if (input == null || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    if (val != null && typeof val === "object" && !Array.isArray(val)) {
      out[k] = stripSensitiveFields(val);
    } else {
      out[k] = val;
    }
  }
  return out;
}

function isJwtExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const base64 = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof json.exp === "number") {
      return json.exp * 1000 <= Date.now();
    }
    return false;
  } catch {
    return true;
  }
}

export type AuthState =
  | { status: "anonymous" }
  | { status: "guest" }
  | { status: "signedIn"; role: PortalRole; accessToken: string; payload: Record<string, unknown> };

export type SignInOptions = { role?: PortalRole; accessToken?: string };

type AuthContextValue = {
  auth: AuthState;
  signInMember: (payload: Record<string, unknown>, options?: SignInOptions) => void;
  continueGuest: () => void;
  signOut: () => void;
  getAccessToken: () => string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: "anonymous" });

  useEffect(() => {
    try {
      const raw =
        localStorage.getItem(AUTH_STORAGE) ?? sessionStorage.getItem(AUTH_STORAGE);
      if (!raw) return;
      const s = JSON.parse(raw) as {
        accessToken?: string;
        role?: PortalRole;
        payload?: Record<string, unknown>;
      };
      if (s.accessToken && !isJwtExpired(s.accessToken) && s.role && s.payload) {
        const sanitized = stripSensitiveFields(s.payload);
        setAuth({ status: "signedIn", role: s.role, accessToken: s.accessToken, payload: sanitized });
        // Re-save sanitized payload in case an older session contained credentials.
        const packed = JSON.stringify({ accessToken: s.accessToken, role: s.role, payload: sanitized });
        if (localStorage.getItem(AUTH_STORAGE)) localStorage.setItem(AUTH_STORAGE, packed);
        if (sessionStorage.getItem(AUTH_STORAGE)) sessionStorage.setItem(AUTH_STORAGE, packed);
      } else {
        localStorage.removeItem(AUTH_STORAGE);
        sessionStorage.removeItem(AUTH_STORAGE);
      }
    } catch {
      localStorage.removeItem(AUTH_STORAGE);
      sessionStorage.removeItem(AUTH_STORAGE);
    }
  }, []);

  useEffect(() => {
    if (auth.status !== "signedIn" || !auth.accessToken) return;
    let cancelled = false;
    void getAuthMe(auth.accessToken).then((me) => {
      if (cancelled || !me) return;
      setAuth((prev) => {
        if (prev.status !== "signedIn") return prev;
        const safeProfile = me.profile ? stripSensitiveFields(me.profile) : {};
        const mergedPayload: Record<string, unknown> = {
          ...safeProfile,
          ...prev.payload,
          session: {
            ...(typeof prev.payload.session === "object" && prev.payload.session ? prev.payload.session : {}),
            userId: me.userId,
            email: me.email,
            role: me.role,
          },
        };
        return { ...prev, payload: mergedPayload };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [auth.status, auth.status === "signedIn" ? auth.accessToken : ""]);

  const signInMember = useCallback((payload: Record<string, unknown>, options?: SignInOptions) => {
    const fromApi =
      options?.role ??
      (getAtPath(payload, "session.role") as PortalRole | undefined) ??
      (getAtPath(payload, "identity.role") as PortalRole | undefined);
    const role: PortalRole =
      fromApi === "vendor" || fromApi === "admin" ? fromApi : "shopper";
    const accessToken =
      options?.accessToken ?? (getAtPath(payload, "session.accessToken") as string | undefined) ?? "";
    const remember = getAtPath(payload, "session.rememberMe") === true;
    const safePayload = stripSensitiveFields(payload);
    setAuth({ status: "signedIn", role, accessToken, payload: safePayload });

    if (accessToken) {
      const packed = JSON.stringify({ accessToken, role, payload: safePayload });
      sessionStorage.setItem(AUTH_STORAGE, packed);
      if (remember) localStorage.setItem(AUTH_STORAGE, packed);
      else localStorage.removeItem(AUTH_STORAGE);
    }
  }, []);

  const continueGuest = useCallback(() => {
    setAuth({ status: "guest" });
  }, []);

  const signOut = useCallback(() => {
    sessionStorage.removeItem(AUTH_STORAGE);
    localStorage.removeItem(AUTH_STORAGE);
    setAuth({ status: "anonymous" });
  }, []);

  const getAccessToken = useCallback(() => {
    if (auth.status !== "signedIn") return null;
    if (isJwtExpired(auth.accessToken)) return null;
    return auth.accessToken;
  }, [auth]);

  const value = useMemo(
    () => ({ auth, signInMember, continueGuest, signOut, getAccessToken }),
    [auth, signInMember, continueGuest, signOut, getAccessToken]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used within AuthProvider");
  return v;
}
