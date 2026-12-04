// What the app may know about persistence: nothing outside src/db/ imports an ORM or driver,
// so another ORM means another implementation of this, picked in ./index.ts.
export interface Storage {
  users: UserRepository;
  /** Resolves once the database answers; rejects if it can't be reached. */
  connect(): Promise<void>;
  close(): Promise<void>;
}

export interface User {
  id: string;
  /** Lowercased and trimmed: the identity, so two spellings never become two users. */
  email: string;
  createdAt: Date;
}

export interface UserRepository {
  /** The user with this email, created on first sight. */
  findOrCreate(email: string): Promise<User>;
  /** Null when no user has that id. */
  get(id: string): Promise<User | null>;
}
