# asert

Three apps, one host. The root creators proxy sends `demo.*` to `proxy/` (:12345), which splits by path:

| App | Port | What |
| --- | --- | --- |
| [`proxy/`](proxy/) | 12345 | Express + http-proxy-middleware: `/api/*` to backend (prefix stripped), the rest to web. |
| [`web/`](web/) | 12346 | Landing (`/`) and editor (`/app`). Front only: no API, no secrets. |
| [`backend/`](backend/) | 12347 | Express: `/edit`, `/figure`, `/auth`, `/health`. Holds `ANTHROPIC_API_KEY`, `DATABASE_URL` and `AUTH_SECRET` in `backend/.env`. |

Each folder is its own npm package. `./dev.sh` runs all three (open :12345); `./deploy.sh` builds and restarts them on the server. Node 24 (`.nvmrc`).

## Storage

Supabase Postgres via Drizzle. The app only sees `Storage` (`backend/src/db/storage.ts`); Drizzle and the driver live in `backend/src/db/drizzle/`, and `backend/src/db/index.ts` is the one place that picks the implementation.

No migration files: `backend/src/db/drizzle/schema.ts` is the source of truth and `npm run db:push` syncs the database to it (`db:studio` to browse).

## Auth

Email login under `/api/auth` (`POST /login {email}`, `POST /logout`, `GET /me`). The session is a stateless cookie signed with `AUTH_SECRET`; users live in the `users` table. There is no email OTP yet: `LoginChallenge` (`backend/src/auth/challenge.ts`) is where it plugs in, and until then anyone can log in as any email. `/edit` and `/figure` require a session. The backend refuses to start without `DATABASE_URL` and `AUTH_SECRET`, or when the database doesn't answer.
