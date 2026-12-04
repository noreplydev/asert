# asert

Three apps, one host. The root creators proxy sends `demo.*` to `proxy/` (:12345), which splits by path:

| App | Port | What |
| --- | --- | --- |
| [`proxy/`](proxy/) | 12345 | Express + http-proxy-middleware: `/api/*` to backend (prefix stripped), the rest to web. |
| [`web/`](web/) | 12346 | Landing (`/`) and editor (`/app`). Front only: no API, no secrets. |
| [`backend/`](backend/) | 12347 | Express: `/access`, `/edit`, `/figure`. Holds `ANTHROPIC_API_KEY`, `ACCESS_CODE` and `DATABASE_URL` in `backend/.env`. |

Each folder is its own npm package. `./dev.sh` runs all three (open :12345); `./deploy.sh` builds and restarts them on the server. Node 24 (`.nvmrc`).

## Storage

Supabase Postgres via Drizzle. The app only sees `Storage` (`backend/src/db/storage.ts`); Drizzle and the driver live in `backend/src/db/drizzle/`, and `backend/src/db/index.ts` is the one place that picks the implementation.

No migration files: `backend/src/db/drizzle/schema.ts` is the source of truth and `npm run db:push` syncs the database to it (`db:studio` to browse).
