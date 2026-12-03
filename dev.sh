#!/usr/bin/env bash
# Open http://localhost:12345 (the proxy), not web's own port.
set -euo pipefail
cd "$(dirname "$0")"

npx concurrently \
  --names "WEB,PROXY" \
  --prefix-colors "green,cyan" \
  "cd ./web && npm install && npm run dev" \
  "cd ./proxy && npm install && npm start"
