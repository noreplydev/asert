import "./tailwind.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AccessGate } from "./components/AccessGate";
import { Landing } from "./Landing";
import { Workspace } from "./Workspace";
import "./styles.css";

/** The editor lives under /app; /pricing and /for/<audience> have their own pages; every other path is the landing. */
const inApp = /^\/app(\/|$)/.test(location.pathname);
// index.html carries the landing's English head; the editor's chrome is Spanish.
if (inApp) {
  document.documentElement.lang = "es";
  document.title = "Editor";
}
const PAGES = { "/pricing": "pricing" } as const;
const path = location.pathname.replace(/\/$/, "");
const forSlug = path.match(/^\/for\/([\w-]+)$/)?.[1] ?? "";
const page = forSlug ? "for" : (PAGES[path as keyof typeof PAGES] ?? "home");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {inApp ? (
      <AccessGate>
        <Workspace />
      </AccessGate>
    ) : (
      <Landing page={page} forSlug={forSlug} />
    )}
  </StrictMode>,
);
