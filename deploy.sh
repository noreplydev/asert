#!/usr/bin/env bash
# Builds asert and (re)starts backend, web and proxy: a few seconds down, and AI requests in flight are cut.
# Run on the server, from anywhere:
#   bash deploy.sh            pull, install, build, restart
#   bash deploy.sh --no-pull  same, on the code already here
set -euo pipefail

cd "$(dirname "$0")"

PORT=12345
STATE=.deploy
PULL=1
[[ "${1:-}" == "--no-pull" ]] && PULL=0

say() { printf '\033[1;34m▌\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

command -v node >/dev/null || die "Node is not installed."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=19)?0:1)' \
  || die "Node 20.19 or newer is required (found $(node -v))."

env_value() { grep -hE "^$1=" backend/.env 2>/dev/null | tail -n1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/'; }

# AI_CLI wins over the key: the backend spawns it with this script's PATH and user, so check it as they'll see it.
AI_CLI="$(env_value AI_CLI || true)" # unset is fine; pipefail would end the script here
if [[ -n "$AI_CLI" ]]; then
  cli_bin="${AI_CLI%% *}"
  command -v "$cli_bin" >/dev/null \
    || die "AI_CLI: '$cli_bin' isn't on this PATH, so the backend won't find it either. Use its full path, e.g. AI_CLI=$HOME/.local/bin/claude"
  "$cli_bin" auth status 2>/dev/null | grep -Eq '"loggedIn": *true' \
    || die "AI_CLI: '$cli_bin' isn't logged in for $(whoami). Run '$cli_bin auth login' on this server, as this user."
  say "AI runs through '$AI_CLI' with $(whoami)'s login"
else
  [[ -n "$(env_value ANTHROPIC_API_KEY)" ]] || die "backend/.env needs ANTHROPIC_API_KEY, or AI_CLI to run the AI through the claude CLI"
fi
[[ -n "$(env_value DATABASE_URL)" ]] || die "DATABASE_URL is missing from backend/.env"
[[ -n "$(env_value AUTH_SECRET)" ]] || die "AUTH_SECRET is missing from backend/.env"
[[ -n "$(env_value RESEND_API_KEY)" ]] || die "RESEND_API_KEY is missing from backend/.env: login codes would only reach the log."
[[ -n "$(env_value EMAIL_FROM)" ]] || die "EMAIL_FROM is missing from backend/.env"

if (( PULL )) && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "There are uncommitted changes; commit them or use --no-pull."
  say "Pulling changes"
  git pull --ff-only
fi

say "Installing dependencies"
(cd backend && npm ci --no-audit --no-fund)
(cd web && npm ci --no-audit --no-fund)
(cd proxy && npm ci --no-audit --no-fund)

say "Building web"
(cd web && npm run build)

mkdir -p "$STATE"

# Before the split, web alone held :12345 as "asert"; it must go or the proxy can't bind.
if command -v pm2 >/dev/null; then
  pm2 delete asert >/dev/null 2>&1 || true
  say "Restarting with pm2"
  pm2 describe asert-backend >/dev/null 2>&1 && pm2 restart asert-backend --update-env \
    || pm2 start node --name asert-backend --cwd backend -- --env-file-if-exists=.env src/index.ts
  pm2 describe asert-web >/dev/null 2>&1 && pm2 restart asert-web --update-env \
    || pm2 start web/node_modules/vite/bin/vite.js --name asert-web --cwd web -- preview --host
  pm2 describe asert-proxy >/dev/null 2>&1 && pm2 restart asert-proxy --update-env \
    || pm2 start proxy/index.js --name asert-proxy --cwd proxy
  pm2 save >/dev/null
else
  stop() {
    local pid_file="$STATE/$1.pid"
    [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null || return 0
    say "Stopping $1"
    kill "$(cat "$pid_file")"
    for _ in {1..20}; do kill -0 "$(cat "$pid_file")" 2>/dev/null || break; sleep 0.25; done
  }
  stop asert
  stop backend
  stop web
  stop proxy
  say "Starting"
  # node directly, not through npm, so each pid is the server's own and stopping it stops the server.
  (cd backend && nohup node --env-file-if-exists=.env src/index.ts >"../$STATE/backend.log" 2>&1 & echo $! >"../$STATE/backend.pid")
  (cd web && nohup node node_modules/vite/bin/vite.js preview --host >"../$STATE/web.log" 2>&1 & echo $! >"../$STATE/web.pid")
  (cd proxy && nohup node index.js >"../$STATE/proxy.log" 2>&1 & echo $! >"../$STATE/proxy.pid")
fi

say "Checking it answers through the proxy"
for _ in {1..40}; do
  if curl -fsS "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
    say "Ready: http://localhost:$PORT  (editor at /app)"
    exit 0
  fi
  sleep 0.5
done

tail -n 20 "$STATE"/backend.log "$STATE"/web.log "$STATE"/proxy.log 2>/dev/null >&2 || true
die "Nothing answers on port $PORT."
