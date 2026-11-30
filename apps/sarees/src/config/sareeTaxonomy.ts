export type SareeCategoryItem = {
  id: string;
  slug: string;
  label: string;
  departmentId: string;
  departmentLabel: string;
  sortOrder: number;
};

export type SareeDepartment = {
  id: string;
  label: string;
  slug: string;
  description: string;
  categories: SareeCategoryItem[];
};

export const ENTERPRISE_SAREE_DEPARTMENTS: SareeDepartment[] = [
  {
    id: "weaves-origins",
    label: "Weaves & Origins",
    slug: "weaves-origins",
    description: "Iconic regional weaving clusters, heritage looms, and geographical drapes.",
    categories: [
      { id: "cat_kan", slug: "kanjeevaram", label: "Kanjeevaram", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 10 },
      { id: "cat_banarasi", slug: "banarasi", label: "Banarasi", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 15 },
      { id: "cat_paithani", slug: "paithani", label: "Paithani", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 20 },
      { id: "cat_chanderi", slug: "chanderi", label: "Chanderi & Maheshwari", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 25 },
      { id: "cat_ikat", slug: "ikat-patola", label: "Pochampally Ikat & Patola", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 30 },
      { id: "cat_gadwal", slug: "gadwal-uppada", label: "Gadwal & Uppada", departmentId: "weaves-origins", departmentLabel: "Weaves & Origins", sortOrder: 35 },
    ],
  },
  {
    id: "fabrics-materials",
    label: "Fabrics & Materials",
    slug: "fabrics-materials",
    description: "Pure silks, delicate organzas, crisp linens, and breathable handloom yarns.",
    categories: [
      { id: "cat_silk", slug: "silk", label: "Silk Sarees", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 40 },
      { id: "cat_organza", slug: "organza-tissue", label: "Organza & Tissue", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 45 },
      { id: "cat_georgette", slug: "georgette-chiffon", label: "Georgette & Chiffon", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 50 },
      { id: "cat_linen_cotton", slug: "linen-cotton", label: "Linen & Cotton", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 55 },
      { id: "cat_crepe_satin", slug: "crepe-satin", label: "Crepe & Satin", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 60 },
      { id: "cat_handloom", slug: "handlooms", label: "Pure Handlooms", departmentId: "fabrics-materials", departmentLabel: "Fabrics & Materials", sortOrder: 65 },
    ],
  },
  {
    id: "crafts-occasions",
    label: "Crafts & Occasions",
    slug: "crafts-occasions",
    description: "Handcrafted motifs, zari ornamentation, and drapes curated for weddings and celebrations.",
    categories: [
      { id: "pcat_kalamkari", slug: "kalamkari", label: "Kalamkari", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 70 },
      { id: "cat_bandhani", slug: "bandhani", label: "Bandhani & Leheriya", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 75 },
      { id: "cat_zari", slug: "zari-embroidery", label: "Zari & Embroidery", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 80 },
      { id: "cat_bridal", slug: "bridal-heritage", label: "Bridal Heritage", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 85 },
      { id: "cat_festive", slug: "festive", label: "Festive Celebrations", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 90 },
      { id: "cat_daily", slug: "daily-wear", label: "Daily & Office Elegance", departmentId: "crafts-occasions", departmentLabel: "Crafts & Occasions", sortOrder: 95 },
    ],
  },
];

export const ALL_SAREE_CATEGORIES: SareeCategoryItem[] = ENTERPRISE_SAREE_DEPARTMENTS.flatMap(
  (dept) => dept.categories
);
