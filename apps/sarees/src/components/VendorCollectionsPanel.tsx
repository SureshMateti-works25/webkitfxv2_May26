import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  createVendorCollection,
  formatCommerceApiError,
  listCatalogCollections,
  putVendorProductWorkspace,
  type CatalogCollectionItem,
} from "../lib/commerceApi.js";

type Props = {
  token: string;
  productId: string;
  assignedIdsCsv: string;
  saving: boolean;
  onSavingChange: (busy: boolean) => void;
  onSaved: () => Promise<void>;
  onFlash: (msg: string) => void;
  onError: (msg: string | null) => void;
};

export function VendorCollectionsPanel({
  token,
  productId,
  assignedIdsCsv,
  saving,
  onSavingChange,
  onSaved,
  onFlash,
  onError,
}: Props) {
  const [collections, setCollections] = useState<CatalogCollectionItem[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    assignedIdsCsv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setSelectedIds(
      assignedIdsCsv
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
  }, [assignedIdsCsv]);

  useEffect(() => {
    let cancelled = false;
    void listCatalogCollections()
      .then((rows) => {
        if (!cancelled) setCollections(rows);
      })
      .catch((err) => {
        if (!cancelled) onError(formatCommerceApiError(err));
      });
    return () => {
      cancelled = true;
    };
  }, [onError]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreateCollection = async () => {
    const title = newTitle.trim();
    if (!title) {
      onError("Enter a collection name (e.g. Diwali Banarasi Edit).");
      return;
    }
    setCreating(true);
    onError(null);
    try {
      const created = await createVendorCollection(token, { title });
      setCollections((prev) => (prev ? [...prev, created] : [created]));
      setSelectedIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setNewTitle("");
      window.dispatchEvent(new CustomEvent("nistta:collections-updated"));
      onFlash(`Collection "${created.title}" created and selected. Tap Save collections to link this saree.`);
    } catch (err) {
      onError(formatCommerceApiError(err));
    } finally {
      setCreating(false);
    }
  };

  const handleSave = async () => {
    onSavingChange(true);
    onError(null);
    try {
      await putVendorProductWorkspace(token, productId, { collectionIds: selectedIds });
      await onSaved();
      window.dispatchEvent(new CustomEvent("nistta:collections-updated"));
      onFlash("Collections saved.");
    } catch (err) {
      onError(formatCommerceApiError(err));
    } finally {
      onSavingChange(false);
    }
  };

  return (
    <section className="vendor-workspace-section">
      <h2 className="vendor-workspace-section__title">Collections</h2>
      <p className="vendor-workspace-section__hint">
        Create collections (e.g. <em>Nistta Bridal Edit</em>, <em>Diwali Banarasi</em>) and tick the ones this saree
        belongs to. Collections with active sarees appear automatically in the{" "}
        <strong>Boutiques &amp; Collections</strong> menu.
      </p>

      <div className="vendor-collections-create">
        <label className="vendor-field vendor-field--grow">
          <span>New collection name</span>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Nistta Bridal Edit 2026"
            disabled={creating || saving}
          />
        </label>
        <button
          type="button"
          className="shell-btn shell-btn--outline"
          disabled={creating || saving}
          onClick={() => void handleCreateCollection()}
        >
          {creating ? "Creating…" : "+ Create collection"}
        </button>
      </div>

      <div className="vendor-collections-picker">
        <p className="vendor-collections-picker__label">Assign this saree to collections:</p>
        {collections === null ? (
          <p className="vendor-workspace-section__hint">Loading collections…</p>
        ) : collections.length === 0 ? (
          <p className="vendor-workspace-section__hint">No collections yet. Create your first collection above.</p>
        ) : (
          <ul className="vendor-collections-list">
            {collections.map((c) => {
              const checked = selectedIds.includes(c.id);
              return (
                <li key={c.id} className={`vendor-collections-item${checked ? " is-checked" : ""}`}>
                  <label className="vendor-collections-item__check">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={saving || creating}
                      onChange={() => toggleId(c.id)}
                    />
                    <span className="vendor-collections-item__title">{c.title}</span>
                  </label>
                  <Link
                    to={`/search?collection=${encodeURIComponent(c.slug)}`}
                    className="vendor-collections-item__link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    View ({c.slug}) ↗
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="vendor-workspace-section__actions">
        <button
          type="button"
          className="shell-btn shell-btn--primary"
          disabled={saving || creating}
          onClick={() => void handleSave()}
        >
          {saving ? "Saving…" : "Save collections"}
        </button>
      </div>
    </section>
  );
}
