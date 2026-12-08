/** Which landing a path shows: /pricing and /for/<audience> have their own; every other path is the home page. */
export function routeOf(pathname: string): { page: "home" | "pricing" | "for"; forSlug: string } {
  const path = pathname.replace(/\/$/, "");
  const forSlug = path.match(/^\/for\/([\w-]+)$/)?.[1] ?? "";
  return { page: forSlug ? "for" : path === "/pricing" ? "pricing" : "home", forSlug };
}

/** Names a landing, so main.tsx can tell whether the prerendered markup it finds is the page it is about to render. */
export const pageKey = ({ page, forSlug }: ReturnType<typeof routeOf>) => (page === "for" ? `for/${forSlug}` : page);
