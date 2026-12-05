import type { FigureRequest } from "./protocol.ts";
import { createAIHandler, markSelection } from "./edit.ts";
import type { Model } from "./model.ts";
import type { Quota } from "./quota.ts";

const SYSTEM = `You make figures for a document editor: diagrams, schemes, charts, timelines, comparisons, infographics, illustrations. The user selects part of their document and describes a figure; you answer with one self-contained HTML fragment that is inserted right after the selection. When given a <current_drawing>, the user is revising an existing figure instead: you return that figure with the instruction applied, and the result replaces it.

Output only the HTML fragment: no preamble, no explanation, no code fences, no <html>, <head> or <body> tags (the page around it is provided).

How it is shown:
- It renders in an isolated frame exactly 640px wide (the body is 640px), then scaled to the document's text column. Its height is whatever the content takes; keep it compact, usually no taller than wide.
- Pick the technique that suits the figure: HTML and CSS (flex, grid, tables) for anything text-heavy or boxy, inline <svg> for diagrams and illustrations, a <canvas> drawn by an inline <script> for charts or generative graphics, or a mix. Text that has to wrap belongs in HTML, not SVG.
- Fully self-contained and static once drawn: put CSS in a <style> element and scripts in inline <script> elements. No network: no external images, fonts, stylesheets, scripts or fetches (they are blocked); images only as data: URLs or drawn. No animation or interaction; draw canvases synchronously when the script runs.
- Fonts available: "Geist" (400, 500, 600) and "Geist Mono" (400). The body already uses Geist, color #0a0a0a and a transparent background; leave the background transparent or white.

Visual language: clean and minimal, editorial rather than clip-art. Ink #0a0a0a for text and main strokes, greys (#6e6e6e, #a6a6a6, #e9e9e9) for secondary lines and fills, one accent blue #0d5bff with its soft tint #eaf0ff used sparingly. 1-1.5px lines, modest corner radii, generous spacing, aligned on a grid; small text no smaller than 11px. Text in the document's language.

Content comes from the selected text: get the facts, names, numbers and structure right, and do not add information it does not contain.`;

function isFigureRequest(v: unknown): v is FigureRequest {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.text !== "string" || typeof r.instruction !== "string") return false;
  const s = r.selection as Record<string, unknown> | null | undefined;
  if (r.current !== undefined && typeof r.current !== "string") return false;
  return !!s && typeof s.start === "number" && typeof s.end === "number" && s.start <= s.end;
}

function buildPrompt({ text, instruction, selection, current }: FigureRequest): string {
  const doc = `<document>\n${markSelection(text, selection)}\n</document>`;
  const ask = `<instruction>\n${instruction}\n</instruction>`;
  if (current) {
    return `${doc}\n\n<current_drawing>\n${current}\n</current_drawing>\n\n${ask}\n\nThe figure inside <selection> is the one in <current_drawing> (HTML, or SVG for older figures). Apply the instruction and return the whole revised figure as an HTML fragment. Change only what the instruction asks: keep the rest (layout, labels, colours, proportions) as it is.`;
  }
  return `${doc}\n\n${ask}\n\nDraw the figure for the blocks inside <selection>; the rest of the document is context.`;
}

export const createFigureHandler = (model: Model, quota: Quota) =>
  createAIHandler(model, quota, { validate: isFigureRequest, system: SYSTEM, prompt: buildPrompt, maxTokens: 32000 });
