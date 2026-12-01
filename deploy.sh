#!/usr/bin/env bash
# Builds asert and (re)starts it on port 12345. Run on the server, from anywhere:
#   bash deploy.sh            pull, install, build, restart
#   bash deploy.sh --no-pull  same, on the code already here
set -euo pipefail

cd "$(dirname "$0")"

PORT=12345
STATE=.deploy
PID_FILE="$STATE/asert.pid"
LOG_FILE="$STATE/asert.log"
PULL=1
[[ "${1:-}" == "--no-pull" ]] && PULL=0

say() { printf '\033[1;34m▌\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# Vite needs Node 20.19+.
command -v node >/dev/null || die "Node no está instalado."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=19)?0:1)' \
  || die "Hace falta Node 20.19 o superior (tienes $(node -v))."

# The server reads these at start; without them the AI fails or the editor is open to anyone.
env_value() { grep -hE "^$1=" .env .env.production 2>/dev/null | tail -n1 | cut -d= -f2-; }
[[ -n "$(env_value ANTHROPIC_API_KEY)" ]] || die "Falta ANTHROPIC_API_KEY en .env"
[[ -n "$(env_value ACCESS_CODE)" ]] || die "Falta ACCESS_CODE en .env: el editor quedaría abierto a cualquiera."

if (( PULL )) && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "Hay cambios sin commitear; haz commit o usa --no-pull."
  say "Bajando cambios"
  git pull --ff-only
fi

say "Instalando dependencias"
npm ci --no-audit --no-fund

say "Compilando"
npm run build

mkdir -p "$STATE"

if command -v pm2 >/dev/null; then
  say "Reiniciando con pm2"
  if pm2 describe asert >/dev/null 2>&1; then
    pm2 restart asert --update-env
  else
    pm2 start node_modules/vite/bin/vite.js --name asert -- preview --host
  fi
  pm2 save >/dev/null
else
  if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    say "Parando la versión anterior"
    kill "$(cat "$PID_FILE")"
    for _ in {1..20}; do kill -0 "$(cat "$PID_FILE")" 2>/dev/null || break; sleep 0.25; done
  fi
  say "Arrancando"
  # Vite directly, not through npm, so the pid is the server's own and stopping it stops the server.
  nohup node node_modules/vite/bin/vite.js preview --host >"$LOG_FILE" 2>&1 &
  echo $! >"$PID_FILE"
fi

say "Comprobando que responde"
for _ in {1..40}; do
  if curl -fsS "http://localhost:$PORT/api/access" >/dev/null 2>&1; then
    say "Listo: http://localhost:$PORT  (editor en /app)"
    exit 0
  fi
  sleep 0.5
done

[[ -f "$LOG_FILE" ]] && tail -n 20 "$LOG_FILE" >&2
die "No responde en el puerto $PORT."
