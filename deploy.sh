#!/usr/bin/env bash
# Builds asert and (re)starts web and proxy. Run on the server, from anywhere:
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

command -v node >/dev/null || die "Node no está instalado."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=19)?0:1)' \
  || die "Hace falta Node 20.19 o superior (tienes $(node -v))."

env_value() { grep -hE "^$1=" web/.env web/.env.production 2>/dev/null | tail -n1 | cut -d= -f2-; }
[[ -n "$(env_value ANTHROPIC_API_KEY)" ]] || die "Falta ANTHROPIC_API_KEY en web/.env"
[[ -n "$(env_value ACCESS_CODE)" ]] || die "Falta ACCESS_CODE en web/.env: el editor quedaría abierto a cualquiera."

if (( PULL )) && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "Hay cambios sin commitear; haz commit o usa --no-pull."
  say "Bajando cambios"
  git pull --ff-only
fi

say "Instalando dependencias"
(cd web && npm ci --no-audit --no-fund)
(cd proxy && npm ci --no-audit --no-fund)

say "Compilando web"
(cd web && npm run build)

mkdir -p "$STATE"

# Before the split, web alone held :12345 as "asert"; it must go or the proxy can't bind.
if command -v pm2 >/dev/null; then
  pm2 delete asert >/dev/null 2>&1 || true
  say "Reiniciando con pm2"
  pm2 describe asert-web >/dev/null 2>&1 && pm2 restart asert-web --update-env \
    || pm2 start web/node_modules/vite/bin/vite.js --name asert-web --cwd web -- preview --host
  pm2 describe asert-proxy >/dev/null 2>&1 && pm2 restart asert-proxy --update-env \
    || pm2 start proxy/index.js --name asert-proxy --cwd proxy
  pm2 save >/dev/null
else
  stop() {
    local pid_file="$STATE/$1.pid"
    [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null || return 0
    say "Parando $1"
    kill "$(cat "$pid_file")"
    for _ in {1..20}; do kill -0 "$(cat "$pid_file")" 2>/dev/null || break; sleep 0.25; done
  }
  stop asert
  stop web
  stop proxy
  say "Arrancando"
  # node directly, not through npm, so each pid is the server's own and stopping it stops the server.
  (cd web && nohup node node_modules/vite/bin/vite.js preview --host >"../$STATE/web.log" 2>&1 & echo $! >"../$STATE/web.pid")
  (cd proxy && nohup node index.js >"../$STATE/proxy.log" 2>&1 & echo $! >"../$STATE/proxy.pid")
fi

say "Comprobando que responde a través del proxy"
for _ in {1..40}; do
  if curl -fsS "http://localhost:$PORT/api/access" >/dev/null 2>&1; then
    say "Listo: http://localhost:$PORT  (editor en /app)"
    exit 0
  fi
  sleep 0.5
done

tail -n 20 "$STATE"/web.log "$STATE"/proxy.log 2>/dev/null >&2 || true
die "No responde en el puerto $PORT."
