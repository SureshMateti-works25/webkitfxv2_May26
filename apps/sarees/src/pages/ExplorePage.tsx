import { HomeCatalogRails } from "./HomeCatalogRails.js";

/** Catalogue rails showcase (`/explore`): Shop by department, category rails, Trending, Recently added & visited. */
export function ExplorePage() {
  return (
    <div className="landing-page--fullbleed">
      <HomeCatalogRails />
    </div>
  );
}
