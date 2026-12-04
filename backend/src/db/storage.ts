// What the app may know about persistence: nothing outside src/db/ imports an ORM or driver,
// so another ORM means another implementation of this, picked in ./index.ts.
export interface Storage {
  /** Resolves once the database answers; rejects if it can't be reached. */
  connect(): Promise<void>;
  close(): Promise<void>;
}
