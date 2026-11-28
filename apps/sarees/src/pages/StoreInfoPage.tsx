import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getShell } from "../config/getShell.js";

const PREFS_KEY = "sarees.shopper.prefs.v1";

type NotificationPrefs = {
  orderUpdatesEmail: boolean;
  whatsappConcierge: boolean;
  newCollectionsDigest: boolean;
};

function readPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { orderUpdatesEmail: true, whatsappConcierge: true, newCollectionsDigest: false };
    return {
      orderUpdatesEmail: true,
      whatsappConcierge: true,
      newCollectionsDigest: false,
      ...(JSON.parse(raw) as Partial<NotificationPrefs>),
    };
  } catch {
    return { orderUpdatesEmail: true, whatsappConcierge: true, newCollectionsDigest: false };
  }
}

export function StoreInfoPage() {
  const { pathname } = useLocation();
  const shell = getShell();
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => readPrefs());
  const [savedNotice, setSavedNotice] = useState(false);

  const savePrefs = (next: NotificationPrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } catch {
      /* ignore */
    }
  };

  if (pathname === "/support") {
    return (
      <div className="screen-prose">
        <h1>{shell.screens.support.title}</h1>
        <p>{shell.screens.support.body}</p>
        <ul>
          <li>
            <strong>Order status &amp; dispatch:</strong>{" "}
            <Link to="/orders/track">Track an order</Link> using your Order ID and checkout email.
          </li>
          <li>
            <strong>Customer care email:</strong>{" "}
            <a href={`mailto:${shell.footer.contact.email}`}>{shell.footer.contact.email}</a> ({shell.footer.contact.hours})
          </li>
          <li>
            <strong>Telephone / WhatsApp concierge:</strong> {shell.footer.support.phone}
          </li>
          <li>
            <strong>Returns &amp; quality guarantee:</strong> Unused sarees with original tags and Silk/Handloom labels may be returned within 7 days of delivery.
          </li>
        </ul>
      </div>
    );
  }

  if (pathname === "/legal/privacy") {
    return (
      <div className="screen-prose">
        <h1>{shell.screens.legalPrivacy.title}</h1>
        <p>{shell.screens.legalPrivacy.body}</p>
        <h2>Information we collect</h2>
        <p>We collect contact, shipping, and GST/business details strictly to process orders, verify partner weavers/boutiques, and issue GST-compliant invoices.</p>
        <h2>Data protection</h2>
        <p>Credentials are hashed at rest, transport is encrypted over HTTPS, and session tokens are time-limited. Contact {shell.footer.contact.email} for account deletion requests.</p>
      </div>
    );
  }

  if (pathname === "/legal/terms") {
    return (
      <div className="screen-prose">
        <h1>{shell.screens.legalTerms.title}</h1>
        <p>{shell.screens.legalTerms.body}</p>
        <h2>Orders &amp; pricing</h2>
        <p>All listed prices are verified server-side at checkout in INR. Handloom and artisanal weaves may carry minor natural variations characteristic of authentic craftsmanship.</p>
        <h2>Vendor obligations</h2>
        <p>Registered sellers warrant GST compliance, accurate fabric/zari disclosures, and timely dispatch against confirmed orders.</p>
      </div>
    );
  }

  if (pathname === "/settings" || pathname === "/settings/notifications" || pathname === "/communication") {
    return (
      <div className="screen-prose">
        <h1>{pathname === "/communication" ? shell.screens.communication.title : shell.screens.settings.title}</h1>
        <p>Manage how you receive order updates, dispatch alerts, and seasonal collection previews.</p>
        <div style={{ display: "grid", gap: "0.75rem", maxWidth: "28rem", marginTop: "1rem" }}>
          <label style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={prefs.orderUpdatesEmail}
              onChange={(e) => savePrefs({ ...prefs, orderUpdatesEmail: e.target.checked })}
            />
            <span>Order confirmation &amp; shipping email updates</span>
          </label>
          <label style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={prefs.whatsappConcierge}
              onChange={(e) => savePrefs({ ...prefs, whatsappConcierge: e.target.checked })}
            />
            <span>WhatsApp styling &amp; drape assistance</span>
          </label>
          <label style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={prefs.newCollectionsDigest}
              onChange={(e) => savePrefs({ ...prefs, newCollectionsDigest: e.target.checked })}
            />
            <span>Festive &amp; bridal collection announcements</span>
          </label>
        </div>
        {savedNotice ? (
          <p role="status" style={{ marginTop: "0.75rem" }}>
            Preferences saved.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="screen-prose">
      <h1>{shell.screens.support.title}</h1>
      <p>{shell.screens.support.body}</p>
    </div>
  );
}
