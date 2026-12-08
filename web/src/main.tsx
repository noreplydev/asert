import "./tailwind.css";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { AccessGate } from "./components/AccessGate";
import { Landing } from "./Landing";
import { pageKey, routeOf } from "./route";
import { Workspace } from "./Workspace";
import "./styles.css";

/** The editor lives under /app; every other path is a landing. */
const inApp = /^\/app(\/|$)/.test(location.pathname);
// index.html carries the landing's English head; the editor's chrome is Spanish.
if (inApp) {
  document.documentElement.lang = "es";
  document.title = "Editor";
}
const route = routeOf(location.pathname);
const root = document.getElementById("root")!;

const tree = (
  <StrictMode>
    {inApp ? (
      <AccessGate>
        <Workspace />
      </AccessGate>
    ) : (
      <Landing page={route.page} forSlug={route.forSlug} />
    )}
  </StrictMode>
);

// The build prerenders each landing into its own HTML; a path served another page's markup (index.html is every
// fallback) is rendered over it instead.
if (!inApp && root.dataset.page === pageKey(route)) hydrateRoot(root, tree);
else createRoot(root).render(tree);
