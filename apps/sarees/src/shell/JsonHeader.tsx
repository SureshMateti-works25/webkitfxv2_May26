import { getAtPath } from "@webkitfxv2/core-engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import type { AuthState } from "../auth/AuthContext.js";
import { useCart } from "../cart/CartContext.js";
import type { ShellConfig, ShellNavItem } from "../config/shell.types.js";
import { ENTERPRISE_SAREE_DEPARTMENTS } from "../config/sareeTaxonomy.js";
import {
  listCatalogCollections,
  listCatalogProducts,
  type CatalogCollectionItem,
} from "../lib/commerceApi.js";

const BOUTIQUES_DEPT_ID = "boutiques-collections";

const CURATED_COLLECTION_LINKS: { label: string; to: string; sub: string }[] = [
  { label: "All Boutiques Directory", to: "/boutique", sub: "Browse by studio" },
  { label: "Bridal Heritage", to: "/browse/bridal-heritage", sub: "Wedding edit" },
  { label: "Festive Celebrations", to: "/browse/festive", sub: "Seasonal edit" },
  { label: "Pure Handlooms", to: "/browse/handlooms", sub: "Artisan weaves" },
];

type HeaderBoutique = { code: string; name: string };
let cachedBoutiques: HeaderBoutique[] | null = null;
let cachedCollections: CatalogCollectionItem[] | null = null;

type JsonHeaderProps = {
  shell: ShellConfig;
  auth: AuthState;
  applicationTypeLabel: string;
  onSignOut: () => void;
  onContinueGuest: () => void;
};

function IconGlyph({ name, className }: { name: string; className?: string }) {
  if (name === "home") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 10.5 9-7.5 9 7.5" /><path d="M5.5 9.5V20a1 1 0 0 0 1 1h4v-5.5a1.5 1.5 0 0 1 3 0V21h4a1 1 0 0 0 1-1V9.5" /></svg>;
  if (name === "explore") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.75" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.75" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.75" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.75" /></svg>;
  if (name === "search") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7.5" /><path d="m20.5 20.5-4.2-4.2" /></svg>;
  if (name === "cart") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8h12l1.2 11.2a1.6 1.6 0 0 1-1.6 1.8H6.4a1.6 1.6 0 0 1-1.6-1.8L6 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
  if (name === "login") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h3.5A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5H15" /><path d="m10 17 5-5-5-5" /><path d="M15 12H3" /></svg>;
  if (name === "logout") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5.5A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3H9" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>;
  if (name === "profile") return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-5A4.5 4.5 0 0 0 5 19.5V21" /><circle cx="12" cy="7.5" r="3.75" /></svg>;
  if (name === "sparkle") return <svg className={className} width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2l2.1 6.9L21 11l-6.9 2.1L12 20l-2.1-6.9L3 11l6.9-2.1L12 2z" /></svg>;
  return <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /></svg>;
}

function roleKey(auth: AuthState): "guest" | "shopper" | "vendor" | "admin" {
  if (auth.status !== "signedIn") return "guest";
  return auth.role;
}

function navForAuth(shell: ShellConfig, auth: AuthState): ShellNavItem[] {
  return shell.header.navByAuth[roleKey(auth)] ?? [];
}

export function JsonHeader({
  shell,
  auth,
  applicationTypeLabel,
  onSignOut,
  onContinueGuest,
}: JsonHeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const isPdp = location.pathname.startsWith("/p/") || location.pathname.includes("/storefront");
  const { totalQuantity: cartQty } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openDeptId, setOpenDeptId] = useState<string | null>(null);
  const [boutiques, setBoutiques] = useState<HeaderBoutique[]>(() => cachedBoutiques ?? []);
  const [collections, setCollections] = useState<CatalogCollectionItem[]>(() => cachedCollections ?? []);
  const activeDept = useMemo(
    () => ENTERPRISE_SAREE_DEPARTMENTS.find((d) => d.id === openDeptId) ?? null,
    [openDeptId]
  );
  const isBoutiquesOpen = openDeptId === BOUTIQUES_DEPT_ID;
  const profileWrapRef = useRef<HTMLDivElement>(null);
  const subnavWrapRef = useRef<HTMLElement>(null);
  const labels = shell.header.sessionLabels;
  const centerNav = useMemo(() => navForAuth(shell, auth), [shell, auth]);
  const cartItem = useMemo(() => centerNav.find((item) => item.path === "/cart"), [centerNav]);
  const centerNavWithoutCart = useMemo(
    () => centerNav.filter((item) => item.path !== "/cart"),
    [centerNav]
  );

  const profileItems = auth.status === "signedIn" ? shell.header.profileMenu[auth.role] : [];
  const signedInLabel = useMemo(() => {
    if (auth.status !== "signedIn") return "";
    const email = String(getAtPath(auth.payload, "session.email") ?? "").trim();
    const login = String(getAtPath(auth.payload, "credentials.loginName") ?? "").trim();
    return email || login;
  }, [auth]);

  const profileMenuAria =
    signedInLabel.length > 0
      ? `${shell.header.profileMenuAria}: ${signedInLabel}`
      : shell.header.profileMenuAria;

  const isGuestLike = auth.status === "anonymous" || auth.status === "guest";

  const resolveNavPath = (path: string) => path;

  useEffect(() => {
    if (!profileOpen) return;
    const onDoc = (e: MouseEvent) => {
      const el = profileWrapRef.current;
      if (el && !el.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [profileOpen]);

  const handleDeptMouseEnter = (deptId: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches) {
      setOpenDeptId(deptId);
    }
  };

  const handleNavMouseLeave = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches) {
      setOpenDeptId(null);
    }
  };

  useEffect(() => {
    setOpenDeptId(null);
  }, [location.pathname]);

  useEffect(() => {
    if (cachedBoutiques !== null) return;
    let cancelled = false;
    void listCatalogProducts({ page: 1, pageSize: 48, sort: "published_desc" })
      .then((res) => {
        if (cancelled) return;
        const byCode = new Map<string, HeaderBoutique>();
        for (const item of res.items) {
          const code = item.vendorCode?.trim();
          if (!code) continue;
          const displayName = item.vendorDisplayName?.trim() || code;
          const existing = byCode.get(code);
          if (!existing || (existing.name === code && displayName !== code)) {
            byCode.set(code, { code, name: displayName });
          }
        }
        const list = Array.from(byCode.values());
        cachedBoutiques = list;
        setBoutiques(list);
      })
      .catch(() => {
        // Ignore transient nav fetch errors; curated links still show.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadCols = () => {
      void listCatalogCollections()
        .then((rows) => {
          if (cancelled) return;
          cachedCollections = rows;
          setCollections(rows);
        })
        .catch(() => {
          // Ignore transient collection fetch errors
        });
    };
    if (cachedCollections === null) {
      loadCols();
    }
    const onUpdated = () => {
      cachedCollections = null;
      loadCols();
    };
    window.addEventListener("nistta:collections-updated", onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("nistta:collections-updated", onUpdated);
    };
  }, []);

  useEffect(() => {
    if (!openDeptId) return;
    const onDoc = (e: MouseEvent) => {
      const el = subnavWrapRef.current;
      if (el && !el.contains(e.target as Node)) setOpenDeptId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenDeptId(null);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [openDeptId]);

  return (
    <header className="shell-header shell-header--enterprise">
      <div className="shell-header-inner">
        <div className="shell-header-start">
          <button
            type="button"
            className="shell-menu-toggle"
            aria-expanded={mobileOpen}
            aria-label="Menu"
            onClick={() => setMobileOpen((o) => !o)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <Link
            to="/"
            className="shell-brand"
            onClick={() => setMobileOpen(false)}
            aria-label={`${shell.app.name} ${applicationTypeLabel} — Home`}
          >
            <span className="shell-brand-frame">
              <img
                className="shell-brand-img"
                src={shell.brand.logoSrc}
                alt=""
                width={96}
                height={62}
                decoding="async"
              />
            </span>
            <span className="shell-brand-text">
              <span className="shell-brand-name">{shell.app.name}</span>
              <span className="shell-brand-subline">
                <span className="shell-brand-app-type">{applicationTypeLabel}</span>
                <span className="shell-brand-tagline-dot" aria-hidden="true">✦</span>
                <span className="shell-brand-craft">Handloom Studio</span>
              </span>
            </span>
          </Link>
        </div>

        <nav className="shell-nav shell-nav--luxury" aria-label="Primary">
          {centerNavWithoutCart.map((item) => {
            const to = resolveNavPath(item.path);
            const navEnd = to === "/vendor/products" ? false : to === "/";
            return (
              <NavLink
                key={`${item.path}-${item.label}`}
                to={to}
                end={navEnd}
                title={item.label}
                aria-label={item.label}
                className={({ isActive }) =>
                  ["shell-nav-pill", isActive ? "shell-nav-active" : ""].filter(Boolean).join(" ")
                }
              >
                <IconGlyph name={item.icon ?? "dot"} className="shell-nav-pill__icon" />
                <span className="shell-nav-pill__label">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="shell-header-end">
          {cartItem ? (
            <NavLink
              to={resolveNavPath("/cart")}
              title={cartItem.label}
              aria-label={cartQty > 0 ? `${cartItem.label}, ${cartQty} items` : cartItem.label}
              className={({ isActive }) =>
                ["shell-header-cart", isActive ? "shell-header-cart--active" : ""].filter(Boolean).join(" ")
              }
              onClick={() => setMobileOpen(false)}
            >
              <span className="shell-nav-icon-stack" aria-hidden>
                <IconGlyph name="cart" className="shell-header-cart__icon" />
                {cartQty > 0 ? (
                  <span className="shell-cart-badge">{cartQty > 99 ? "99+" : cartQty}</span>
                ) : null}
              </span>
              <span className="shell-header-cart__label">{cartItem.label}</span>
            </NavLink>
          ) : null}
          <div className="shell-header-actions">
          {auth.status === "signedIn" ? (
            <>
              <div className="shell-profile-cluster" ref={profileWrapRef}>
                {signedInLabel ? (
                  <span className="shell-user-identity" title={signedInLabel}>
                    {signedInLabel}
                  </span>
                ) : null}
                <div className="shell-settings-wrap">
                  <button
                    type="button"
                    className="shell-icon-btn"
                    aria-expanded={profileOpen}
                    aria-haspopup="true"
                    aria-label={profileMenuAria}
                    onClick={() => setProfileOpen((o) => !o)}
                  >
                    <IconGlyph name="profile" />
                  </button>
                  {profileOpen ? (
                    <div className="shell-settings-panel" role="menu">
                      {profileItems.map((item) => (
                        <Link key={item.path} to={item.path} role="menuitem" onClick={() => setProfileOpen(false)}>
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="shell-icon-btn"
                aria-label={labels.logout}
                title={labels.logout}
                onClick={() => {
                  onSignOut();
                  navigate("/");
                }}
              >
                <IconGlyph name="logout" />
              </button>
            </>
          ) : null}
          </div>
        </div>
      </div>

      {!isPdp ? (
        <nav
          className="shell-subnav"
          aria-label="Explore saree collections"
          ref={subnavWrapRef}
          onMouseLeave={handleNavMouseLeave}
        >
          <div className="shell-subnav__inner">
            <NavLink
              to="/explore"
              end
              className={({ isActive }) =>
                ["shell-subnav__link", "shell-subnav__link--featured", isActive ? "shell-subnav__link--active" : ""]
                  .filter(Boolean)
                  .join(" ")
              }
              onMouseEnter={handleNavMouseLeave}
            >
              <IconGlyph name="sparkle" className="shell-subnav__icon" />
              <span>Explore</span>
            </NavLink>

            {ENTERPRISE_SAREE_DEPARTMENTS.map((dept) => {
              const isOpen = openDeptId === dept.id;
              return (
                <div
                  key={dept.id}
                  className="shell-subnav__group"
                  onMouseEnter={() => handleDeptMouseEnter(dept.id)}
                >
                  <button
                    type="button"
                    className={`shell-subnav__link shell-subnav__dept-btn${isOpen ? " shell-subnav__link--active" : ""}`}
                    aria-expanded={isOpen}
                    aria-haspopup="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      const isTouch = typeof window !== "undefined" && !window.matchMedia("(hover: hover)").matches;
                      if (isTouch) {
                        setOpenDeptId((cur) => (cur === dept.id ? null : dept.id));
                      } else {
                        setOpenDeptId(dept.id);
                      }
                    }}
                  >
                    <span>{dept.label}</span>
                    <svg
                      className={`shell-subnav__caret${isOpen ? " shell-subnav__caret--open" : ""}`}
                      width="10"
                      height="6"
                      viewBox="0 0 10 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m1 1 4 4 4-4" />
                    </svg>
                  </button>
                </div>
              );
            })}

            <div
              className="shell-subnav__group"
              onMouseEnter={() => handleDeptMouseEnter(BOUTIQUES_DEPT_ID)}
            >
              <button
                type="button"
                className={`shell-subnav__link shell-subnav__dept-btn${isBoutiquesOpen ? " shell-subnav__link--active" : ""}`}
                aria-expanded={isBoutiquesOpen}
                aria-haspopup="true"
                onClick={(e) => {
                  e.stopPropagation();
                  const isTouch = typeof window !== "undefined" && !window.matchMedia("(hover: hover)").matches;
                  if (isTouch) {
                    setOpenDeptId((cur) => (cur === BOUTIQUES_DEPT_ID ? null : BOUTIQUES_DEPT_ID));
                  } else {
                    setOpenDeptId(BOUTIQUES_DEPT_ID);
                  }
                }}
              >
                <span>Boutiques &amp; Collections</span>
                <svg
                  className={`shell-subnav__caret${isBoutiquesOpen ? " shell-subnav__caret--open" : ""}`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m1 1 4 4 4-4" />
                </svg>
              </button>
            </div>

            <NavLink
              to="/search"
              end
              className={({ isActive }) =>
                ["shell-subnav__link", isActive ? "shell-subnav__link--active" : ""].filter(Boolean).join(" ")
              }
              onMouseEnter={handleNavMouseLeave}
            >
              All Sarees
            </NavLink>
            {auth.status === "signedIn" && auth.role === "vendor" ? (
              <NavLink
                to="/vendor/products"
                className={({ isActive }) =>
                  ["shell-subnav__link", "shell-subnav__link--vendor", isActive ? "shell-subnav__link--active" : ""]
                    .filter(Boolean)
                    .join(" ")
                }
                onMouseEnter={handleNavMouseLeave}
              >
                My products
              </NavLink>
            ) : null}
          </div>

          {activeDept ? (
            <div
              className="shell-subnav__dropdown-panel"
              role="region"
              aria-label={`${activeDept.label} categories`}
            >
              <div className="shell-subnav__dropdown-container">
                <div className="shell-subnav__dropdown-header">
                  <div className="shell-subnav__dropdown-meta">
                    <span className="shell-subnav__dropdown-badge">Department</span>
                    <strong className="shell-subnav__dropdown-title">{activeDept.label}</strong>
                    <span className="shell-subnav__dropdown-desc">{activeDept.description}</span>
                  </div>
                  <NavLink
                    to={`/search?dept=${encodeURIComponent(activeDept.id)}`}
                    className="shell-subnav__dropdown-view-all"
                    onClick={() => setOpenDeptId(null)}
                  >
                    <span className="shell-subnav__view-all-desktop">Browse all in {activeDept.label}</span>
                    <span className="shell-subnav__view-all-mobile">View all</span>
                    <span aria-hidden="true">→</span>
                  </NavLink>
                </div>

                <div className="shell-subnav__dropdown-grid">
                  {activeDept.categories.map((c, idx) => (
                    <NavLink
                      key={c.slug}
                      to={`/browse/${encodeURIComponent(c.slug)}`}
                      className={({ isActive }) =>
                        ["shell-subnav__dropdown-item", isActive ? "shell-subnav__dropdown-item--active" : ""]
                          .filter(Boolean)
                          .join(" ")
                      }
                      onClick={() => setOpenDeptId(null)}
                    >
                      <div className="shell-subnav__dropdown-item-left">
                        <span className="shell-subnav__dropdown-num">0{idx + 1}</span>
                        <div className="shell-subnav__dropdown-item-info">
                          <span className="shell-subnav__dropdown-item-label">{c.label}</span>
                          <span className="shell-subnav__dropdown-item-sub">View collection</span>
                        </div>
                      </div>
                      <span className="shell-subnav__dropdown-arrow" aria-hidden="true">→</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          ) : isBoutiquesOpen ? (
            <div
              className="shell-subnav__dropdown-panel"
              role="region"
              aria-label="Boutiques and Collections"
            >
              <div className="shell-subnav__dropdown-container">
                <div className="shell-subnav__dropdown-header">
                  <div className="shell-subnav__dropdown-meta">
                    <span className="shell-subnav__dropdown-badge">Curated</span>
                    <strong className="shell-subnav__dropdown-title">Boutiques &amp; Collections</strong>
                    <span className="shell-subnav__dropdown-desc">
                      Shop all sarees grouped by verified partner boutique or seasonal edit.
                    </span>
                  </div>
                  <NavLink
                    to="/boutique"
                    className="shell-subnav__dropdown-view-all"
                    onClick={() => setOpenDeptId(null)}
                  >
                    <span className="shell-subnav__view-all-desktop">View all Boutiques</span>
                    <span className="shell-subnav__view-all-mobile">All Boutiques</span>
                    <span aria-hidden="true">→</span>
                  </NavLink>
                </div>

                <div className="shell-subnav__dropdown-grid">
                  {collections.slice(0, 6).map((col, idx) => (
                    <NavLink
                      key={`col-${col.id}`}
                      to={`/search?collection=${encodeURIComponent(col.slug)}`}
                      className={({ isActive }) =>
                        ["shell-subnav__dropdown-item", isActive ? "shell-subnav__dropdown-item--active" : ""]
                          .filter(Boolean)
                          .join(" ")
                      }
                      onClick={() => setOpenDeptId(null)}
                    >
                      <div className="shell-subnav__dropdown-item-left">
                        <span className="shell-subnav__dropdown-num">C{idx + 1}</span>
                        <div className="shell-subnav__dropdown-item-info">
                          <span className="shell-subnav__dropdown-item-label">{col.title}</span>
                          <span className="shell-subnav__dropdown-item-sub">Curated collection</span>
                        </div>
                      </div>
                      <span className="shell-subnav__dropdown-arrow" aria-hidden="true">→</span>
                    </NavLink>
                  ))}
                  {boutiques.slice(0, 4).map((b, idx) => (
                    <NavLink
                      key={`boutique-${b.code}`}
                      to={`/boutique/${encodeURIComponent(b.code)}`}
                      className={({ isActive }) =>
                        ["shell-subnav__dropdown-item", isActive ? "shell-subnav__dropdown-item--active" : ""]
                          .filter(Boolean)
                          .join(" ")
                      }
                      onClick={() => setOpenDeptId(null)}
                    >
                      <div className="shell-subnav__dropdown-item-left">
                        <span className="shell-subnav__dropdown-num">B{idx + 1}</span>
                        <div className="shell-subnav__dropdown-item-info">
                          <span className="shell-subnav__dropdown-item-label">{b.name}</span>
                          <span className="shell-subnav__dropdown-item-sub">Verified boutique</span>
                        </div>
                      </div>
                      <span className="shell-subnav__dropdown-arrow" aria-hidden="true">→</span>
                    </NavLink>
                  ))}
                  {CURATED_COLLECTION_LINKS.slice(
                    0,
                    Math.max(1, 6 - Math.min(6, collections.length + boutiques.length))
                  ).map((col, idx) => (
                    <NavLink
                      key={col.to}
                      to={col.to}
                      className={({ isActive }) =>
                        ["shell-subnav__dropdown-item", isActive ? "shell-subnav__dropdown-item--active" : ""]
                          .filter(Boolean)
                          .join(" ")
                      }
                      onClick={() => setOpenDeptId(null)}
                    >
                      <div className="shell-subnav__dropdown-item-left">
                        <span className="shell-subnav__dropdown-num">0{idx + 1}</span>
                        <div className="shell-subnav__dropdown-item-info">
                          <span className="shell-subnav__dropdown-item-label">{col.label}</span>
                          <span className="shell-subnav__dropdown-item-sub">{col.sub}</span>
                        </div>
                      </div>
                      <span className="shell-subnav__dropdown-arrow" aria-hidden="true">→</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </nav>
      ) : null}

      {mobileOpen ? (
        <nav className="shell-mobile-nav" aria-label="Mobile primary">
          {centerNavWithoutCart.map((item) => {
            const to = resolveNavPath(item.path);
            const navEnd = to === "/vendor/products" ? false : to === "/";
            return (
              <NavLink
                key={`${item.path}-${item.label}`}
                to={to}
                end={navEnd}
                className={({ isActive }) => (isActive ? "shell-nav-active" : undefined)}
                onClick={() => setMobileOpen(false)}
              >
                {item.label}
              </NavLink>
            );
          })}

          <div className="shell-mobile-nav__departments">
            <p className="shell-mobile-nav__section-title">Shop by Department</p>
            {ENTERPRISE_SAREE_DEPARTMENTS.map((dept) => (
              <div key={dept.id} className="shell-mobile-nav__dept-group">
                <div className="shell-mobile-nav__dept-header">
                  <span className="shell-mobile-nav__dept-name">{dept.label}</span>
                </div>
                <div className="shell-mobile-nav__dept-grid">
                  {dept.categories.map((c) => (
                    <NavLink
                      key={c.slug}
                      to={`/browse/${encodeURIComponent(c.slug)}`}
                      className={({ isActive }) =>
                        ["shell-mobile-nav__dept-link", isActive ? "shell-nav-active" : ""].filter(Boolean).join(" ")
                      }
                      onClick={() => setMobileOpen(false)}
                    >
                      {c.label}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}

            <div className="shell-mobile-nav__dept-group">
              <div className="shell-mobile-nav__dept-header">
                <span className="shell-mobile-nav__dept-name">Boutiques &amp; Collections</span>
              </div>
              <div className="shell-mobile-nav__dept-grid">
                <NavLink
                  to="/boutique"
                  className={({ isActive }) =>
                    ["shell-mobile-nav__dept-link", isActive ? "shell-nav-active" : ""].filter(Boolean).join(" ")
                  }
                  onClick={() => setMobileOpen(false)}
                >
                  All Boutiques
                </NavLink>
                {collections.slice(0, 5).map((col) => (
                  <NavLink
                    key={`mobile-col-${col.id}`}
                    to={`/search?collection=${encodeURIComponent(col.slug)}`}
                    className={({ isActive }) =>
                      ["shell-mobile-nav__dept-link", isActive ? "shell-nav-active" : ""].filter(Boolean).join(" ")
                    }
                    onClick={() => setMobileOpen(false)}
                  >
                    {col.title}
                  </NavLink>
                ))}
                {boutiques.slice(0, 4).map((b) => (
                  <NavLink
                    key={`mobile-boutique-${b.code}`}
                    to={`/boutique/${encodeURIComponent(b.code)}`}
                    className={({ isActive }) =>
                      ["shell-mobile-nav__dept-link", isActive ? "shell-nav-active" : ""].filter(Boolean).join(" ")
                    }
                    onClick={() => setMobileOpen(false)}
                  >
                    {b.name}
                  </NavLink>
                ))}
              </div>
            </div>
          </div>

          {auth.status === "signedIn" ? (
            <div className="shell-mobile-nav__profile" role="group" aria-label={profileMenuAria}>
              {signedInLabel ? <p className="shell-mobile-nav__identity">{signedInLabel}</p> : null}
              {profileItems.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) => (isActive ? "shell-nav-active" : undefined)}
                  onClick={() => setMobileOpen(false)}
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
          ) : null}
          {isGuestLike && centerNav.every((x) => x.path !== "/login") ? (
            <Link to="/login" className="shell-mobile-nav__cta" onClick={() => setMobileOpen(false)}>
              {labels.login}
            </Link>
          ) : null}
          {auth.status === "signedIn" ? (
            <button
              type="button"
              className="shell-mobile-nav__danger"
              onClick={() => {
                onSignOut();
                setMobileOpen(false);
                navigate("/");
              }}
            >
              {labels.logout}
            </button>
          ) : null}
          {auth.status === "anonymous" ? (
            <button
              type="button"
              className="shell-mobile-nav__guest"
              onClick={() => {
                onContinueGuest();
                setMobileOpen(false);
                navigate("/");
              }}
            >
              {shell.screens.login.guestCta}
            </button>
          ) : null}
        </nav>
      ) : null}
    </header>
  );
}
