# web

The asert front end: the landing (`/`) and the editor (`/app`). The AI proposes changes and you review them like a `git diff`: accept or reject each block, then apply.

## Running

Node 20.19+ (the root `.nvmrc` pins 24). From the repo root:

```bash
nvm use
cp backend/.env.example backend/.env   # add your ANTHROPIC_API_KEY
./dev.sh                               # open http://localhost:12345
```

## Usage

- Rich-text editor (TipTap): headings, fonts, bold/italic/underline, colour, highlight, links, alignment, lists, tasks, quotes, code. Markdown shortcuts (`# `, `- `, `1. `). A single document, saved in `localStorage`.
- Select text and press **Edit** in the popover, or ⌘J at any time: a field opens right below, inside the sheet. With a selection the AI rewrites only those blocks; without one, the whole document.
- The proposal appears inside the document block by block, as the AI closes each one: removed words struck through in red over the original, the new version in green right below. There is no review mode: you can keep writing.
- Each suggestion: **Accept** / **Reject** in place, or **Accept all** / **Reject all** and ↑↓ navigation from the title bar. Accepting is a normal edit: ⌘Z undoes it.
- Editing a block that has a suggestion discards the suggestion: your edit wins.
- **File → Export to PDF** downloads a real .pdf (vector text, Geist embedded) identical to the editor: the document is laid out off-screen with the same editor and pagination, and each word is drawn where the browser put it (`src/lib/pdf.ts`). **Print** prints only the document, with the same page breaks.
- Unreviewed suggestions are saved with the document: close it, switch documents or come back another day and they are still there. They are re-anchored by searching for their original text; if that text is gone, they are dropped.

## Architecture

- `backend/src/edit.ts` — the backend's `POST /api/edit` (the proxy strips `/api`). Calls `claude-opus-5-5` through the official SDK in streaming mode and forwards the text as NDJSON. The key lives only on the server.
- `src/lib/blocks.ts` — the document's canonical form: HTML with one top-level block per line. What the AI returns is re-parsed with the editor's schema, which sanitises and normalises it.
- `src/lib/diff.ts` — block diff grouped into hunks, with word-level highlighting that leaves tags intact.
- `src/lib/suggestions.ts` — ProseMirror plugin: snapshots the document when the change is requested, places each hunk in the live document by mapping positions through later edits, and paints it with decorations.

The request uses `fallbacks: "default"`: if the model refuses on policy grounds, the API retries on another model within the same call.
