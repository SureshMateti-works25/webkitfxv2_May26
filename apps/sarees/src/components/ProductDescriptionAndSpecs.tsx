import { vendorProductTypeSareeForm } from "../config/forms/index.js";
import type { CatalogProductDetail } from "../lib/commerceApi.js";

type SpecFieldDef = {
  binding?: string;
  label?: string;
  props?: {
    options?: Array<{ value?: string; label?: string }>;
  };
};

type SpecRow = {
  key: string;
  label: string;
  value: string;
};

const SAREE_FORM_FIELDS = ((vendorProductTypeSareeForm as { fields?: Record<string, SpecFieldDef> }).fields ??
  {}) as Record<string, SpecFieldDef>;

const SAREE_FIELD_META_BY_ATTR_KEY = new Map<string, { label: string; options: Map<string, string>; order: number }>();
Object.entries(SAREE_FORM_FIELDS).forEach(([, def], index) => {
  const binding = def.binding ?? "";
  const prefix = "commerce.typeAttributes.";
  if (!binding.startsWith(prefix)) return;
  const key = binding.slice(prefix.length);
  const options = new Map<string, string>();
  for (const opt of def.props?.options ?? []) {
    const val = (opt.value ?? "").trim();
    const lbl = (opt.label ?? "").trim();
    if (val && lbl) options.set(val, lbl);
  }
  SAREE_FIELD_META_BY_ATTR_KEY.set(key, {
    label: (def.label ?? key).trim(),
    options,
    order: index,
  });
});

function formatSpecRows(typeAttributes: Record<string, string> | null | undefined): SpecRow[] {
  if (!typeAttributes) return [];
  const rows: (SpecRow & { order: number })[] = [];
  for (const [key, rawValue] of Object.entries(typeAttributes)) {
    const trimmed = rawValue.trim();
    if (!trimmed) continue;
    const meta = SAREE_FIELD_META_BY_ATTR_KEY.get(key);
    const displayValue = meta?.options.get(trimmed) ?? (key.endsWith("Meters") && !trimmed.endsWith("m") ? `${trimmed} m` : trimmed);
    rows.push({
      key,
      label: meta?.label ?? key,
      value: displayValue,
      order: meta?.order ?? 999,
    });
  }
  rows.sort((a, b) => a.order - b.order);
  return rows.map(({ key, label, value }) => ({ key, label, value }));
}

export function ProductDescriptionAndSpecs({ product }: { product: CatalogProductDetail }) {
  const lines = (product.description ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const specRows = formatSpecRows(product.typeAttributes);

  if (lines.length === 0 && specRows.length === 0) return null;

  return (
    <div className="pdp-page__details">
      {lines.length > 0 ? (
        <section className="pdp-page__highlights" aria-label="Product description">
          <h2 className="pdp-page__section-heading">Product highlights</h2>
          <ul className="pdp-page__highlight-list">
            {lines.map((line, i) => (
              <li key={i} className="pdp-page__highlight-item">
                {line}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {specRows.length > 0 ? (
        <section className="pdp-page__specs" aria-label="Saree specifications">
          <h2 className="pdp-page__section-heading">Specifications</h2>
          <dl className="pdp-page__meta-block">
            {specRows.map((row) => (
              <div key={row.key} className="pdp-page__meta-row">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
