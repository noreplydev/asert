/** Busy signal: a 2×2 of the wordmark's block, lit one cell at a time (styled by `.throbber`). */
export function throbber(label: string): HTMLElement {
  const el = document.createElement("span");
  el.className = "throbber";
  el.setAttribute("role", "status");
  el.setAttribute("aria-label", label);
  for (let i = 0; i < 4; i++) el.appendChild(document.createElement("i"));
  return el;
}
