#!/usr/bin/env bash
# Open http://localhost:12345 (the proxy), not web's own port.
set -euo pipefail
cd "$(dirname "$0")"

npx concurrently \
  --names "BACKEND,WEB,PROXY" \
  --prefix-colors "blue,green,cyan" \
  "cd ./backend && npm install && npm run dev" \
  "cd ./web && npm install && npm run dev" \
  "cd ./proxy && npm install && npm start"
