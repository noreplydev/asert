#!/usr/bin/env bash
# Run on the server: bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$PWD"

(cd backend && npm ci --no-audit --no-fund)
(cd web && npm ci --no-audit --no-fund && npm run build)
(cd proxy && npm ci --no-audit --no-fund)

for app in asert asert-backend asert-web asert-proxy; do pm2 delete "$app" 2>/dev/null || true; done
# A server started outside pm2 keeps the port, and its old code keeps answering.
kill $(lsof -tiTCP:12345-12347 -sTCP:LISTEN) 2>/dev/null || true

pm2 start node --name asert-backend --cwd "$ROOT/backend" -- --env-file-if-exists=.env src/index.ts
pm2 start "$ROOT/web/node_modules/vite/bin/vite.js" --name asert-web --cwd "$ROOT/web" -- preview --host
pm2 start "$ROOT/proxy/index.js" --name asert-proxy --cwd "$ROOT/proxy"
pm2 save
pm2 ls
