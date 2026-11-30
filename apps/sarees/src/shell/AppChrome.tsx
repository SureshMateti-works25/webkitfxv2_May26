import { useLocation } from "react-router-dom";
import { Breadcrumbs } from "./Breadcrumbs.js";
import { ChromeNoticeBar } from "./ChromeNoticeBar.js";
import { EdgeChrome } from "./EdgeChrome.js";
import { Footer } from "./Footer.js";
import { Header } from "./Header.js";
import { ShellBodyWithPromo } from "./ShellBodyWithPromo.js";

export function AppChrome() {
  const location = useLocation();
  const isPdp = location.pathname.startsWith("/p/") || location.pathname.includes("/storefront");

  return (
    <div className="shell-root">
      <Header />
      {!isPdp ? <ChromeNoticeBar /> : null}
      <Breadcrumbs />
      <ShellBodyWithPromo />
      <Footer />
      <EdgeChrome />
    </div>
  );
}


