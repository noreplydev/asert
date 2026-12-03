# asert

Three apps, one host. The root creators proxy sends `demo.*` to `proxy/` (:12345), which splits by path:

| App | Port | What |
| --- | --- | --- |
| [`proxy/`](proxy/) | 12345 | Express + http-proxy-middleware. Everything goes to web for now, `/api` included. |
| [`web/`](web/) | 12346 | Landing (`/`) and editor (`/app`). The AI API still lives here as Vite middleware (`web/server/`). |
| [`backend/`](backend/) | 12347 | Skeleton. Once it serves `/api`, the proxy mounts it in front of web. |

Each folder is its own npm package. `./dev.sh` runs web and proxy; `./deploy.sh` builds and restarts both on the server. Node 24 (`.nvmrc`).
