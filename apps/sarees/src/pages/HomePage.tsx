import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { KoskiiHomePage } from "./KoskiiHomePage.js";
import { PickedForYouSection } from "../components/PickedForYouSection.js";

const SIGNIN_NOTICES: Record<string, string> = {
  "vendor-submitted":
    "Your vendor account is created and you are signed in. Use the profile menu for account options.",
  "shopper-saved": "Your shopper account is ready and you are signed in. Happy browsing.",
  "member-signed-in": "Signed in successfully."
};

export function HomePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const key = (location.state as { notice?: string } | null)?.notice;
    if (!key) return;
    const msg = SIGNIN_NOTICES[key] ?? key;
    setNotice(msg);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  return (
    <div className="landing-page--fullbleed">
      {notice ? (
        <div
          className="home-signin-notice"
          role="status"
          aria-live="polite"
        >
          <p className="home-signin-notice__text">{notice}</p>
          <button
            type="button"
            className="home-signin-notice__dismiss"
            aria-label="Dismiss"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      ) : null}
      <KoskiiHomePage />
      <PickedForYouSection />
    </div>
  );
}
