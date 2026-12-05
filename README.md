# asert

Three apps, one host. The root creators proxy sends `demo.*` to `proxy/` (:12345), which splits by path:

| App | Port | What |
| --- | --- | --- |
| [`proxy/`](proxy/) | 12345 | Express + http-proxy-middleware: `/api/*` to backend (prefix stripped), the rest to web. |
| [`web/`](web/) | 12346 | Landing (`/`) and the workspace (`/app`, `/app/d/:id`). Front only: no API, no secrets. |
| [`backend/`](backend/) | 12347 | Express: `/edit`, `/figure`, `/auth`, `/usage`, `/documents`, `/folders`, `/health`. Holds `ANTHROPIC_API_KEY` (or `AI_CLI`, to use the `claude` CLI's login instead), `DATABASE_URL`, `AUTH_SECRET`, `RESEND_API_KEY` and `EMAIL_FROM` in `backend/.env`. |

Each folder is its own npm package. `./dev.sh` runs all three (open :12345); `./deploy.sh` builds and restarts them on the server. Node 24 (`.nvmrc`).

## Storage

Supabase Postgres via Drizzle. The app only sees `Storage` (`backend/src/db/storage.ts`); Drizzle and the driver live in `backend/src/db/drizzle/`, and `backend/src/db/index.ts` is the one place that picks the implementation.

No migration files: `backend/src/db/drizzle/schema.ts` is the source of truth and `npm run db:push` syncs the database to it (`db:studio` to browse).

## Auth

Email login with a one-time code, under `/api/auth`: `POST /code {email}` mails a 6-digit code (10 minutes, 5 tries, one every 30 s), `POST /login {email, code}` checks it and only then creates the user, `POST /logout`, and `GET /me` (`{user}` or `{user: null}`). Codes go out through `backend/src/mailing/` (Resend, templates under `templates/`); without `RESEND_API_KEY` they're printed to the backend log. Pending codes live in memory, so a restart means asking for a new one.

The session is a stateless cookie signed with `AUTH_SECRET`; users live in the `users` table, each on a plan (`free`, `pro`; new users start on `free`) whose monthly AI edit allowance is in `backend/src/plans.ts`. `/edit` and `/figure` hold one edit in `monthly_usage` once the request is valid and give it back unless the AI finishes its reply, so failed, refused, cut-off or cancelled replies cost nothing; past the allowance they answer 402. `GET /usage` returns `{plan, edits: {used, limit}, documents: {limit}}` (`limit: null` is unlimited). Months are UTC. `/edit` and `/figure` require a session. The backend refuses to start without `DATABASE_URL` and `AUTH_SECRET`, or when the database doesn't answer.

## Documents

Documents and folders belong to the user and live in Postgres; the browser keeps nothing. `/app` shows the sidebar tree with nothing open, `/app/d/:id` opens one in the editor, which saves 800 ms after the last change.

- `GET /documents` lists summaries; `POST /documents {title?, folderId?}` creates one (402 past the plan's `documents` cap: 3 on `free`); `GET`, `PUT {title?, content?, suggestions?, folderId?}` and `DELETE /documents/:id`.
- `GET /folders`; `POST /folders {name, parentId?}`; `PUT /folders/:id {name?, parentId?}` (400 if it would go inside itself); `DELETE /folders/:id` moves what was inside up a level and deletes no document.

A new user starts with one folder, `Docs`, which they can rename or delete like any other. Folders nest without limit and don't count against the cap. Another user's ids answer 404 (folders given as a target, 400).
