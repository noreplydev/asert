import express from "express";
import type { FolderPatch, FolderRepository, User } from "./db/storage.ts";

const MAX_NAME = 120;

function readName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v.trim();
  return name && name.length <= MAX_NAME ? name : null;
}

/** Expects requireUser in front. */
export function createFoldersRouter(folders: FolderRepository) {
  const router = express.Router();
  router.use(express.json());
  const user = (res: express.Response) => res.locals.user as User;
  const parentOk = async (userId: string, parentId: unknown) =>
    parentId === null || parentId === undefined || (typeof parentId === "string" && !!(await folders.get(userId, parentId)));

  router.get("/", async (_req, res) => {
    res.json({ folders: await folders.list(user(res).id) });
  });

  router.post("/", async (req, res) => {
    const name = readName(req.body?.name);
    const parentId = req.body?.parentId ?? null;
    if (!name || !(await parentOk(user(res).id, parentId))) {
      res.status(400).json({ error: "Invalid folder." });
      return;
    }
    res.status(201).json({ folder: await folders.create(user(res).id, name, parentId) });
  });

  router.put("/:id", async (req, res) => {
    const patch: FolderPatch = {};
    if (req.body?.name !== undefined) {
      const name = readName(req.body.name);
      if (!name) {
        res.status(400).json({ error: "Invalid folder." });
        return;
      }
      patch.name = name;
    }
    if (req.body?.parentId !== undefined) {
      if (!(await parentOk(user(res).id, req.body.parentId))) {
        res.status(400).json({ error: "Invalid folder." });
        return;
      }
      patch.parentId = req.body.parentId;
    }
    const result = await folders.update(user(res).id, req.params.id, patch);
    if (result === "cycle") {
      res.status(400).json({ error: "A folder can't go inside itself." });
      return;
    }
    if (result === "not-found") {
      res.status(404).json({ error: "Folder not found." });
      return;
    }
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    if (!(await folders.remove(user(res).id, req.params.id))) {
      res.status(404).json({ error: "Folder not found." });
      return;
    }
    res.status(204).end();
  });

  return router;
}
