import type { Plan } from "../plans.ts";

// What the app may know about persistence: nothing outside src/db/ imports an ORM or driver,
// so another ORM means another implementation of this, picked in ./index.ts.
export interface Storage {
  users: UserRepository;
  usage: UsageRepository;
  documents: DocumentRepository;
  folders: FolderRepository;
  links: LinkRepository;
  /** Resolves once the database answers; rejects if it can't be reached. */
  connect(): Promise<void>;
  close(): Promise<void>;
}

export interface User {
  id: string;
  /** Lowercased and trimmed: the identity, so two spellings never become two users. */
  email: string;
  plan: Plan;
  createdAt: Date;
  stripeCustomerId: string | null;
  subscription: Subscription | null;
}

/** Stripe's subscription as last synced; Stripe is the source of truth. Present on free too while a payment is failing. */
export interface Subscription {
  id: string;
  /** Stripe's status, e.g. active, past_due, canceled. */
  status: string;
  /** Periods renew monthly from here, as Stripe bills them. */
  anchor: Date;
  periodEnd: Date;
  cancelAtPeriodEnd: boolean;
}

export interface UserRepository {
  /** The user with this email, created on first sight; `created` tells the two apart. */
  findOrCreate(email: string): Promise<{ user: User; created: boolean }>;
  /** Null when no user has that id. */
  get(id: string): Promise<User | null>;
  byStripeCustomer(customerId: string): Promise<User | null>;
  /** Links the customer unless the user already has one; the customer the user ends up with. */
  claimStripeCustomer(userId: string, customerId: string): Promise<string>;
  setSubscription(userId: string, plan: Plan, subscription: Subscription | null): Promise<void>;
}

export interface UsageRepository {
  /** Counts one AI edit in `month` (YYYY-MM-01) unless that would pass `limit`; the new total, or null when refused. */
  consumeEdit(userId: string, month: string, limit: number | null): Promise<number | null>;
  /** Gives back one edit consumeEdit counted. */
  releaseEdit(userId: string, month: string): Promise<void>;
  edits(userId: string, month: string): Promise<number>;
}

/** Page margins, mm. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocumentSummary {
  id: string;
  /** Null: at the top of the tree. */
  folderId: string | null;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Document extends DocumentSummary {
  /** Canonical editor HTML, one top-level block per line. */
  content: string;
  /** Null: never set, the editor's default. */
  margins: Margins | null;
  suggestions: unknown[];
}

export type DocumentPatch = Partial<Pick<Document, "title" | "content" | "margins" | "suggestions" | "folderId">>;

/** Every call is scoped to its owner: another user's id behaves as one that doesn't exist. */
export interface DocumentRepository {
  /** Oldest first, so the list keeps its order as documents are edited. */
  list(userId: string): Promise<DocumentSummary[]>;
  get(userId: string, id: string): Promise<Document | null>;
  /** Null when the user already has `limit` documents (null: no limit). */
  create(userId: string, limit: number | null, init?: Pick<DocumentPatch, "title" | "folderId">): Promise<Document | null>;
  /** The new updatedAt, or null when there is no such document. */
  update(userId: string, id: string, patch: DocumentPatch): Promise<Date | null>;
  /** False when there was no such document. */
  remove(userId: string, id: string): Promise<boolean>;
}

export interface Folder {
  id: string;
  /** Null: at the top of the tree. */
  parentId: string | null;
  name: string;
}

export type FolderPatch = Partial<Pick<Folder, "name" | "parentId">>;

/** Scoped to its owner, as DocumentRepository. */
export interface FolderRepository {
  list(userId: string): Promise<Folder[]>;
  get(userId: string, id: string): Promise<Folder | null>;
  create(userId: string, name: string, parentId: string | null): Promise<Folder>;
  /** "cycle" when parentId is the folder itself or one inside it. */
  update(userId: string, id: string, patch: FolderPatch): Promise<"ok" | "not-found" | "cycle">;
  /** Its documents and folders move up to its parent; nothing inside is deleted. */
  remove(userId: string, id: string): Promise<boolean>;
}

/** A document's public text link. Every call but resolve is scoped to the document's owner. */
export interface LinkRepository {
  /** The document's token, made if it has none; null when the document isn't the user's. */
  create(userId: string, documentId: string): Promise<string | null>;
  /** Whoever holds the token reads the document's latest saved title and content. */
  resolve(token: string): Promise<Pick<Document, "title" | "content"> | null>;
}
