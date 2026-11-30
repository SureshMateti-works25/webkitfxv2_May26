import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CatalogGridProductCard } from "../components/CatalogGridProductCard.js";
import {
  EditorialHeroCarousel,
  type EditorialHeroSlide,
} from "../components/EditorialHeroCarousel.js";
import {
  listCatalogCategories,
  listCatalogProducts,
  mediaAssetUrl,
  type CatalogCategoryRow,
  type CatalogProductCard,
} from "../lib/commerceApi.js";
import { ENTERPRISE_SAREE_DEPARTMENTS } from "../config/sareeTaxonomy.js";

const HERO_SLIDES: EditorialHeroSlide[] = [
  {
    id: "bridal-kanjeevaram",
    imageSrc: "/editorial/hero-bridal-kanjeevaram.jpg",
    imageAlt: "Bride draped in crimson gold zari Kanjeevaram silk saree",
    eyebrow: "Wedding & Muhurtham Edit",
    title: "Heirloom Kanjeevaram & Bridal Silks",
    subtitle:
      "Handwoven mulberry silk drapes, temple zari borders, and verified regional weaver collections curated for weddings.",
    primaryCta: { label: "Shop Kanjeevaram", to: "/browse/kanjeevaram" },
    secondaryCta: { label: "Explore Catalogue", to: "/explore" },
  },
  {
    id: "banarasi-festive",
    imageSrc: "/editorial/hero-banarasi-festive.jpg",
    imageAlt: "Woman draped in royal midnight-blue and gold zari Banarasi silk saree",
    eyebrow: "Heritage Banarasi Showcase",
    title: "The Royal Banarasi Collection",
    subtitle:
      "Semi Chiniya, Katan silk, and intricate gold zari brocades crafted for receptions, sangeets, and festive evenings.",
    primaryCta: { label: "Shop Banarasi", to: "/search?q=banarasi" },
    secondaryCta: { label: "Explore All Sarees", to: "/explore" },
  },
  {
    id: "pastel-organza",
    imageSrc: "/editorial/hero-pastel-organza.jpg",
    imageAlt: "Light ivory floral handwoven organza and Chanderi saree in daylight",
    eyebrow: "Artisanal & Daytime Drapes",
    title: "Handpainted Kalamkari & Soft Pastels",
    subtitle:
      "Breathable festive weaves and contemporary floral borders designed for intimate celebrations and daytime gifting.",
    primaryCta: { label: "Shop Kalamkari", to: "/browse/kalamkari" },
    secondaryCta: { label: "Browse Silk Sarees", to: "/browse/silk" },
  },
];

const FALLBACK_CATEGORY_VISUALS: Record<string, string> = {
  kanjeevaram: "/editorial/hero-bridal-kanjeevaram.jpg",
  silk: "/editorial/hero-banarasi-festive.jpg",
  kalamkari: "/editorial/hero-pastel-organza.jpg",
  sarees: "/editorial/hero-bridal-kanjeevaram.jpg",
};

function isSeedPlaceholderKey(key: string | null | undefined): boolean {
  const trimmed = key?.trim() ?? "";
  return /^(?:t1\/)?(?:p_kj001|p_gr_demo_)/i.test(trimmed);
}

function CategoryShowcaseImg({
  imageStorageKey,
  slug,
}: {
  imageStorageKey: string | null | undefined;
  slug: string;
}) {
  const fallbackUrl = FALLBACK_CATEGORY_VISUALS[slug] ?? "/editorial/hero-bridal-kanjeevaram.jpg";
  const rawKey = imageStorageKey?.trim() ?? "";
  const primaryUrl = rawKey && !isSeedPlaceholderKey(rawKey) ? mediaAssetUrl(rawKey) : fallbackUrl;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = failedSrc === primaryUrl ? fallbackUrl : primaryUrl;

  return (
    <img
      src={src}
      alt=""
      width={640}
      height={800}
      loading="lazy"
      decoding="async"
      onLoad={(e) => {
        if (src !== fallbackUrl && e.currentTarget.naturalWidth <= 2 && e.currentTarget.naturalHeight <= 2) {
          setFailedSrc(primaryUrl);
        }
      }}
      onError={() => {
        if (src !== fallbackUrl) setFailedSrc(primaryUrl);
      }}
    />
  );
}

const OCCASION_CARDS = [
  {
    title: "Bridal Heritage",
    subtitle: "Heirloom wedding drapes & temple gold zari",
    to: "/browse/bridal-heritage",
    imageSrc: "/editorial/hero-bridal-kanjeevaram.jpg",
  },
  {
    title: "Festive Celebrations",
    subtitle: "Banarasi brocades, Paithani & vibrant silks",
    to: "/browse/festive",
    imageSrc: "/editorial/hero-banarasi-festive.jpg",
  },
  {
    title: "Daily & Office Elegance",
    subtitle: "Breathable handlooms, linens & organza",
    to: "/browse/daily-wear",
    imageSrc: "/editorial/hero-pastel-organza.jpg",
  },
  {
    title: "Kalamkari & Artisanal",
    subtitle: "Hand-painted narratives & heritage motifs",
    to: "/browse/kalamkari",
    imageSrc: "/editorial/hero-pastel-organza.jpg",
  },
];

const QUICK_DISCOVERY_PILLS = [
  { label: "Explore Catalogue", to: "/explore" },
  // Weaves & Origins
  { label: "Kanjeevaram", to: "/browse/kanjeevaram" },
  { label: "Banarasi", to: "/browse/banarasi" },
  { label: "Paithani", to: "/browse/paithani" },
  { label: "Chanderi", to: "/browse/chanderi" },
  { label: "Pochampally Ikat", to: "/browse/ikat-patola" },
  { label: "Gadwal & Uppada", to: "/browse/gadwal-uppada" },
  // Fabrics & Materials
  { label: "Silk Sarees", to: "/browse/silk" },
  { label: "Organza & Tissue", to: "/browse/organza-tissue" },
  { label: "Georgette & Chiffon", to: "/browse/georgette-chiffon" },
  { label: "Linen & Cotton", to: "/browse/linen-cotton" },
  { label: "Pure Handlooms", to: "/browse/handlooms" },
  // Crafts & Occasions
  { label: "Kalamkari", to: "/browse/kalamkari" },
  { label: "Bandhani", to: "/browse/bandhani" },
  { label: "Zari & Embroidery", to: "/browse/zari-embroidery" },
  { label: "Bridal Heritage", to: "/browse/bridal-heritage" },
  { label: "Festive Celebrations", to: "/browse/festive" },
  { label: "Daily & Office", to: "/browse/daily-wear" },
];

export function KoskiiHomePage() {
  const [categories, setCategories] = useState<CatalogCategoryRow[]>([]);
  const [arrivals, setArrivals] = useState<CatalogProductCard[]>([]);
  const [activeDeptTab, setActiveDeptTab] = useState<string>("weaves-origins");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cats, recent] = await Promise.all([
          listCatalogCategories(),
          listCatalogProducts({ page: 1, pageSize: 8, sort: "published_desc" }),
        ]);
        if (cancelled) return;
        setCategories(cats);
        setArrivals(recent.items);
      } catch {
        /* Non-blocking: hero and curated edits still render cleanly if API is warming */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const showcaseCategories = useMemo(() => {
    const selectedDept =
      ENTERPRISE_SAREE_DEPARTMENTS.find((d) => d.id === activeDeptTab) ??
      ENTERPRISE_SAREE_DEPARTMENTS[0];
    const bySlug = new Map(categories.map((c) => [c.slug.toLowerCase(), c]));
    return selectedDept.categories.map((item) => {
      const match = bySlug.get(item.slug.toLowerCase());
      return {
        id: match?.id ?? item.id,
        slug: item.slug,
        label: item.label,
        imageStorageKey: match?.imageStorageKey ?? null,
        parentId: null,
        parentValueId: "app_sr",
        sortOrder: item.sortOrder,
      };
    });
  }, [categories, activeDeptTab]);

  return (
    <div className="koskii-home">
      <EditorialHeroCarousel slides={HERO_SLIDES} />

      <section className="koskii-trust-strip" aria-label="Nistta storefront highlights">
        <div className="koskii-container koskii-trust-strip__grid">
          <div className="koskii-trust-item">
            <strong>Curated Pure &amp; Art Silks</strong>
            <span>Verified weavers &amp; regional saree boutiques</span>
          </div>
          <div className="koskii-trust-item">
            <strong>Shade-by-Shade Galleries</strong>
            <span>Inspect colour variants, pallu &amp; border details</span>
          </div>
          <div className="koskii-trust-item">
            <strong>GST-Compliant Billing</strong>
            <span>Transparent HSN/GST invoicing on every order</span>
          </div>
          <div className="koskii-trust-item">
            <strong>WhatsApp Styling Help</strong>
            <span>Direct drape guidance &amp; pan-India dispatch</span>
          </div>
        </div>
      </section>

      <section className="koskii-section koskii-container" aria-labelledby="koskii-cat-heading">
        <div className="koskii-section__head">
          <div>
            <p className="koskii-section__eyebrow">Curated categories</p>
            <h2 className="koskii-section__title" id="koskii-cat-heading">
              Shop by weave &amp; category
            </h2>
          </div>
          <Link to="/explore" className="koskii-section__link">
            Explore full catalogue →
          </Link>
        </div>

        <div className="koskii-dept-tabs" role="tablist" aria-label="Saree departments">
          {ENTERPRISE_SAREE_DEPARTMENTS.map((dept) => (
            <button
              key={dept.id}
              type="button"
              role="tab"
              aria-selected={activeDeptTab === dept.id}
              className={`koskii-dept-tab${activeDeptTab === dept.id ? " koskii-dept-tab--active" : ""}`}
              onClick={() => setActiveDeptTab(dept.id)}
            >
              {dept.label}
            </button>
          ))}
        </div>

        <div className="koskii-cat-grid">
          {(showcaseCategories.length > 0
            ? showcaseCategories
            : [
                { id: "kan", slug: "kanjeevaram", label: "Kanjeevaram", imageStorageKey: null, parentId: null, parentValueId: null, sortOrder: 1 },
                { id: "silk", slug: "silk", label: "Silk Sarees", imageStorageKey: null, parentId: null, parentValueId: null, sortOrder: 2 },
                { id: "kal", slug: "kalamkari", label: "Kalamkari", imageStorageKey: null, parentId: null, parentValueId: null, sortOrder: 3 },
              ]
          ).map((cat) => (
              <Link
                key={cat.id}
                to={`/browse/${encodeURIComponent(cat.slug)}`}
                className="koskii-cat-card"
              >
                <div className="koskii-cat-card__media">
                  <CategoryShowcaseImg imageStorageKey={cat.imageStorageKey} slug={cat.slug} />
                </div>
                <div className="koskii-cat-card__meta">
                  <h3>{cat.label}</h3>
                  <span>Shop collection →</span>
                </div>
              </Link>
          ))}
          <Link to="/explore" className="koskii-cat-card koskii-cat-card--explore">
            <div className="koskii-cat-card__media">
              <img
                src="/editorial/hero-pastel-organza.jpg"
                alt=""
                width={640}
                height={800}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="koskii-cat-card__meta">
              <h3>Explore All Rails</h3>
              <span>Departments, trending &amp; new arrivals →</span>
            </div>
          </Link>
        </div>
      </section>

      {arrivals.length > 0 ? (
        <section className="koskii-section koskii-container" aria-labelledby="koskii-arrivals-heading">
          <div className="koskii-section__head">
            <div>
              <p className="koskii-section__eyebrow">Fresh from the loom</p>
              <h2 className="koskii-section__title" id="koskii-arrivals-heading">
                Just landed sarees
              </h2>
            </div>
            <Link to="/explore" className="koskii-section__link">
              View all in Explore →
            </Link>
          </div>
          <div className="koskii-arrivals-grid">
            {arrivals.map((product) => (
              <CatalogGridProductCard key={product.id} product={product} skin="storefront" />
            ))}
          </div>
        </section>
      ) : null}

      <section className="koskii-section koskii-band--warm" aria-labelledby="koskii-occasion-heading">
        <div className="koskii-container">
          <div className="koskii-section__head">
            <div>
              <p className="koskii-section__eyebrow">Celebration wardrobe</p>
              <h2 className="koskii-section__title" id="koskii-occasion-heading">
                Shop by occasion
              </h2>
            </div>
            <Link to="/search" className="koskii-section__link">
              Filter all sarees →
            </Link>
          </div>

          <div className="koskii-occasion-grid">
            {OCCASION_CARDS.map((card) => (
              <Link key={card.title} to={card.to} className="koskii-occasion-card">
                <img src={card.imageSrc} alt="" loading="lazy" decoding="async" />
                <div className="koskii-occasion-card__overlay">
                  <h3>{card.title}</h3>
                  <p>{card.subtitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="koskii-section koskii-container" aria-labelledby="koskii-quick-heading">
        <div className="koskii-section__head">
          <div>
            <p className="koskii-section__eyebrow">Weaves &amp; crafts</p>
            <h2 className="koskii-section__title" id="koskii-quick-heading">
              Popular searches &amp; edits
            </h2>
          </div>
        </div>
        <div className="koskii-pill-row">
          {QUICK_DISCOVERY_PILLS.map((pill) => (
            <Link key={pill.label} to={pill.to} className="koskii-pill">
              {pill.label}
            </Link>
          ))}
        </div>
      </section>

      <section className="koskii-section koskii-container" aria-label="Storefront and vendor portals">
        <div className="koskii-partner-band">
          <div className="koskii-partner-band__copy">
            <p className="koskii-section__eyebrow">Nistta Partner Network</p>
            <h2 className="koskii-section__title">Own a weaving cluster or saree boutique?</h2>
            <p className="koskii-partner-band__text">
              Onboard with GST verification, upload all colour variants in one click, showcase pallu and zari
              specifications, and manage orders from one vendor workspace.
            </p>
          </div>
          <div className="koskii-partner-band__actions">
            <Link to="/signup/vendor" className="koskii-btn koskii-btn--primary">
              Register as vendor
            </Link>
            <Link to="/vendor/products" className="koskii-btn koskii-btn--outline">
              Vendor workspace
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
