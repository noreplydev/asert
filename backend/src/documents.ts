import express from "express";
import type { DocumentPatch, DocumentRepository, FolderRepository, LinkRepository, Margins, User } from "./db/storage.ts";
import { PLANS } from "./plans.ts";

const MAX_TITLE = 300;

/** A4's long side, mm: no margin reaches it. */
const MAX_MARGIN = 297;

function readMargins(value: unknown): Margins | null {
  if (typeof value !== "object" || value === null) return null;
  const { top, right, bottom, left } = value as Record<string, unknown>;
  const ok = (n: unknown): n is number => typeof n === "number" && n >= 0 && n < MAX_MARGIN;
  return ok(top) && ok(right) && ok(bottom) && ok(left) ? { top, right, bottom, left } : null;
}

/** Only the fields present are changed; null when any of them has the wrong shape. */
function readPatch(body: unknown): DocumentPatch | null {
  if (typeof body !== "object" || body === null) return null;
  const { title, content, margins, suggestions, folderId } = body as Record<string, unknown>;
  const patch: DocumentPatch = {};
  if (title !== undefined) {
    if (typeof title !== "string" || title.length > MAX_TITLE) return null;
    patch.title = title;
  }
  if (content !== undefined) {
    if (typeof content !== "string") return null;
    patch.content = content;
  }
  if (margins !== undefined) {
    const read = readMargins(margins);
    if (!read) return null;
    patch.margins = read;
  }
  if (suggestions !== undefined) {
    if (!Array.isArray(suggestions)) return null;
    patch.suggestions = suggestions;
  }
  if (folderId !== undefined) {
    if (folderId !== null && typeof folderId !== "string") return null;
    patch.folderId = folderId;
  }
  return patch;
}

/** Expects requireUser in front. */
export function createDocumentsRouter(documents: DocumentRepository, folders: FolderRepository, links: LinkRepository) {
  const router = express.Router();
  // Images live inside the content as data URLs.
  router.use(express.json({ limit: "25mb" }));
  const user = (res: express.Response) => res.locals.user as User;
  /** A folder the user doesn't own is refused like one that doesn't exist. */
  const folderOk = async (userId: string, folderId: string | null | undefined) =>
    !folderId || !!(await folders.get(userId, folderId));

  router.get("/", async (_req, res) => {
    res.json({ documents: await documents.list(user(res).id) });
  });

  router.post("/", async (req, res) => {
    const { id, plan } = user(res);
    const init = readPatch(req.body ?? {});
    if (!init || init.content !== undefined || init.suggestions !== undefined || !(await folderOk(id, init.folderId))) {
      res.status(400).json({ error: "Invalid document." });
      return;
    }
    const limit = PLANS[plan].documents;
    const doc = await documents.create(id, limit, init);
    if (!doc) {
      res.status(402).json({ error: `Your plan holds ${limit} documents. Delete one or upgrade to keep going.` });
      return;
    }
    res.status(201).json({ document: doc });
  });

  router.get("/:id", async (req, res) => {
    const doc = await documents.get(user(res).id, req.params.id);
    if (!doc) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.json({ document: doc });
  });

  router.put("/:id", async (req, res) => {
    const patch = readPatch(req.body);
    if (!patch || !(await folderOk(user(res).id, patch.folderId))) {
      res.status(400).json({ error: "Invalid document." });
      return;
    }
    const updatedAt = await documents.update(user(res).id, req.params.id, patch);
    if (!updatedAt) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.json({ updatedAt });
  });

  // Copies what's saved: suggestions stay with the original, as they review its text.
  router.post("/:id/duplicate", async (req, res) => {
    const { id, plan } = user(res);
    const source = await documents.get(id, req.params.id);
    if (!source) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    const limit = PLANS[plan].documents;
    const title = source.title ? `${source.title} (copy)`.slice(0, MAX_TITLE) : "";
    const doc = await documents.create(id, limit, { title, content: source.content, margins: source.margins, folderId: source.folderId });
    if (!doc) {
      res.status(402).json({ error: `Your plan holds ${limit} documents. Delete one or upgrade to keep going.` });
      return;
    }
    res.status(201).json({ document: doc });
  });

  // The document's one public text link, made the first time it's asked for.
  router.post("/:id/link", async (req, res) => {
    const token = await links.create(user(res).id, req.params.id);
    if (!token) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.json({ token });
  });

  router.delete("/:id", async (req, res) => {
    if (!(await documents.remove(user(res).id, req.params.id))) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.status(204).end();
  });

  return router;
}
