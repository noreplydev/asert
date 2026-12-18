import { toHtml } from "./blocks";
import { DEFAULT_MARGINS, type Margins } from "./margins";
import type { StoredSuggestion } from "./suggestions";

export interface DocSummary {
  id: string;
  /** Null: at the top of the tree. */
  folderId: string | null;
  title: string;
  updatedAt: number;
}

export interface Doc extends DocSummary {
  /** Canonical HTML, one top-level block per line. */
  content: string;
  /** Every sheet that hasn't set its own uses these. */
  margins: Margins;
  /** Unreviewed AI suggestions, kept so they can be reviewed in a later session. */
  suggestions?: StoredSuggestion[];
}

export type DocPatch = Partial<Pick<Doc, "title" | "content" | "margins" | "suggestions" | "folderId">>;

export interface Folder {
  id: string;
  /** Null: at the top of the tree. */
  parentId: string | null;
  name: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `HTTP ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

type Wire<T> = Omit<T, "updatedAt"> & { updatedAt: string };

const summary = (d: Wire<DocSummary>): DocSummary => ({
  id: d.id,
  folderId: d.folderId,
  title: d.title,
  updatedAt: Date.parse(d.updatedAt),
});

const full = (d: Wire<Omit<Doc, "margins">> & { margins?: Margins | null }): Doc => ({
  ...summary(d),
  content: toHtml(d.content),
  margins: d.margins ?? DEFAULT_MARGINS,
  suggestions: d.suggestions?.length ? d.suggestions : undefined,
});

export const listDocs = () => call<{ documents: Wire<DocSummary>[] }>("/documents").then((r) => r.documents.map(summary));

export const getDoc = (id: string) => call<{ document: Wire<Doc> }>(`/documents/${id}`).then((r) => full(r.document));

export const createDoc = (init: Pick<DocPatch, "title" | "folderId"> = {}) =>
  call<{ document: Wire<Doc> }>("/documents", { method: "POST", body: JSON.stringify(init) }).then((r) => full(r.document));

export const duplicateDoc = (id: string) =>
  call<{ document: Wire<Doc> }>(`/documents/${id}/duplicate`, { method: "POST" }).then((r) => full(r.document));

export const saveDoc = (id: string, patch: DocPatch) =>
  call<{ updatedAt: string }>(`/documents/${id}`, { method: "PUT", body: JSON.stringify(patch) }).then((r) =>
    Date.parse(r.updatedAt),
  );

export const deleteDoc = (id: string) => call<void>(`/documents/${id}`, { method: "DELETE" });

export const listFolders = () => call<{ folders: Folder[] }>("/folders").then((r) => r.folders);

export const createFolder = (name: string, parentId: string | null) =>
  call<{ folder: Folder }>("/folders", { method: "POST", body: JSON.stringify({ name, parentId }) }).then((r) => r.folder);

export const updateFolder = (id: string, patch: Partial<Pick<Folder, "name" | "parentId">>) =>
  call<void>(`/folders/${id}`, { method: "PUT", body: JSON.stringify(patch) });

export const deleteFolder = (id: string) => call<void>(`/folders/${id}`, { method: "DELETE" });
