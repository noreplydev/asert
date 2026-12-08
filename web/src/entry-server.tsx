import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { Landing } from "./Landing";
import { routeOf } from "./route";

/** The landing's markup for `path`, for the build to put inside #root; main.tsx hydrates it. */
export function render(path: string): string {
  const { page, forSlug } = routeOf(path);
  return renderToString(
    <StrictMode>
      <Landing page={page} forSlug={forSlug} />
    </StrictMode>,
  );
}
