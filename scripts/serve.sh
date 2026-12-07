#!/usr/bin/env bash
# Serve the whole platform from this machine, for the demo and peer tests (docs/hosting.md).
# One backend process serves both the pages and /api. With --tunnel, a Cloudflare quick tunnel gives it a free
# public https link (no account needed).
#
#   scripts/serve.sh --check                 check the tools, the key file and the port; change nothing
#   scripts/serve.sh                         build, then serve on http://127.0.0.1:8000 (this machine only)
#   scripts/serve.sh --tunnel                same, plus a public https://<random>.trycloudflare.com link
#   scripts/serve.sh --lan                   serve on the local network: http://<this machine's address>:8000
#   scripts/serve.sh --tunnel --reset        start from the fresh demo scenario (or --reset=midpoint, ...)
#   scripts/serve.sh --tunnel --skip-build   skip npm ci and the frontend build (a restart; frontend/dist exists)
#
# Settings (environment variables):
#   PORT     local port (default 8000)
#   APP_DB   the SQLite database (default ~/.local/share/coop-platform/app.db: outside the repo, kept across restarts)
#   DEMO_CONTROLS  who may reset the demo or move its clock: "local" (default with --tunnel/--lan: only this
#            machine, at http://127.0.0.1:$PORT), "off" (nobody), "on" (anyone with the link; not recommended)
#
# The school's OpenRouter key never goes through this script or the repo: the backend reads it from
# ~/.config/coop-platform/secrets.env (or $COOP_SECRETS_FILE). Ctrl+C stops everything.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8000}"
export APP_DB="${APP_DB:-$HOME/.local/share/coop-platform/app.db}"
SECRETS="${COOP_SECRETS_FILE:-$HOME/.config/coop-platform/secrets.env}"
TUNNEL=0 LAN=0 BUILD=1 CHECK=0 RESET=""
for arg in "$@"; do
  case "$arg" in
    --tunnel) TUNNEL=1 ;;
    --lan) LAN=1 ;;
    --skip-build) BUILD=0 ;;
    --check) CHECK=1 ;;
    --reset) RESET=fresh ;;
    --reset=*) RESET="${arg#--reset=}" ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done
if [ "$TUNNEL" -eq 1 ] && [ "$LAN" -eq 1 ]; then echo "Choose --tunnel or --lan, not both." >&2; exit 2; fi
case "$RESET" in
  ""|fresh|reviewed|midpoint|end) ;;
  *) echo "Unknown scenario '$RESET': use fresh, reviewed, midpoint or end." >&2; exit 2 ;;
esac

# ---------- checks ----------
problems=0
ok() { printf '  ok    %s\n' "$1"; }
warn() { printf '  note  %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; problems=$((problems + 1)); }
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; }

echo "==> Checking this machine"
if command -v uv >/dev/null; then ok "uv $(uv --version | awk '{print $2}')"; else fail "uv is missing: https://docs.astral.sh/uv/getting-started/installation/"; fi
command -v curl >/dev/null && ok "curl" || fail "curl is missing: install it with your package manager"
if command -v node >/dev/null; then
  if [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then ok "Node $(node --version)"; else fail "Node $(node --version) is too old: install Node 22"; fi
elif [ "$BUILD" -eq 0 ] && [ -f "$ROOT/frontend/dist/index.html" ]; then
  warn "Node is missing (fine with --skip-build, frontend/dist exists)"
else
  fail "Node is missing: install Node 22 (docs/hosting.md)"
fi
if command -v cloudflared >/dev/null; then
  ok "$(cloudflared --version 2>&1 | head -n1)"
elif [ "$TUNNEL" -eq 1 ]; then
  fail "cloudflared is missing: install it from Cloudflare's downloads page (docs/hosting.md)"
else
  warn "cloudflared is missing (needed only for --tunnel)"
fi
if [ -f "$SECRETS" ]; then
  mode="$(stat -c %a "$SECRETS" 2>/dev/null || stat -f %Lp "$SECRETS")"
  if [ "$mode" = "600" ]; then ok "key file $SECRETS (mode 600)"; else fail "key file $SECRETS is mode $mode: run chmod 600 \"$SECRETS\""; fi
  if grep -Eq '^[[:space:]]*OPENROUTER_API_KEY[[:space:]]*=[[:space:]]*[^[:space:]#]' "$SECRETS"; then
    ok "OPENROUTER_API_KEY is set in the key file (value not shown)"
  else
    warn "no OPENROUTER_API_KEY in $SECRETS: the assistant will quote approved answers only"
  fi
else
  warn "no key file at $SECRETS: the assistant will quote approved answers only (docs/hosting.md)"
fi
if port_in_use; then fail "port $PORT is already in use: stop that process or run with PORT=8001"; else ok "port $PORT is free"; fi
ok "database: $APP_DB"
if [ "$problems" -gt 0 ]; then echo "==> $problems problem(s) to fix first." >&2; exit 1; fi
if [ "$CHECK" -eq 1 ]; then echo "==> Ready to serve."; exit 0; fi

# ---------- build ----------
if [ "$BUILD" -eq 1 ]; then
  echo "==> Building the frontend (npm ci, npm run build)"
  (cd "$ROOT/frontend" && npm ci --no-audit --no-fund --loglevel=error && npm run build)
fi
[ -f "$ROOT/frontend/dist/index.html" ] || { echo "frontend/dist is missing: run once without --skip-build." >&2; exit 1; }
echo "==> Installing the backend (uv sync --locked)"
(cd "$ROOT/backend" && uv sync --locked --quiet)

# ---------- serve ----------
APP_PID="" TUNNEL_PID="" LOG=""
cleanup() {
  for pid in $TUNNEL_PID $APP_PID; do
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  [ -n "$LOG" ] && rm -f "$LOG"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

HOST=127.0.0.1
[ "$LAN" -eq 1 ] && HOST=0.0.0.0
# Shared links: visitors can use the app but not reset the shared demo data or move the demo clock.
if [ "$TUNNEL" -eq 1 ] || [ "$LAN" -eq 1 ]; then export DEMO_CONTROLS="${DEMO_CONTROLS:-local}"; fi
[ -n "${DEMO_CONTROLS:-}" ] && echo "==> Demo controls (reset, clock): $DEMO_CONTROLS"
mkdir -p "$(dirname "$APP_DB")"
echo "==> Starting the platform on $HOST:$PORT (one worker; database $APP_DB)"
# One worker: the assistant's model-call limits are counted in memory.
(cd "$ROOT/backend" && exec uv run --locked --no-sync uvicorn app.main:app --host "$HOST" --port "$PORT" --workers 1) &
APP_PID=$!
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  kill -0 "$APP_PID" 2>/dev/null || { echo "The backend failed to start: see the messages above." >&2; exit 1; }
  sleep 0.5
done
curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || { echo "The backend did not answer within 60 seconds." >&2; exit 1; }

if [ -n "$RESET" ]; then
  echo "==> Loading the '$RESET' demo scenario"
  curl -fsS -X POST "http://127.0.0.1:$PORT/api/demo/reset?scenario=$RESET" >/dev/null
fi
status="$(curl -fsS "http://127.0.0.1:$PORT/api/assistant/status" || true)"
case "$status" in
  *'"mode":"llm"'*) echo "==> Assistant: model mode, at most $(printf '%s' "$status" | sed -n 's/.*"daily_cap":\([0-9]*\).*/\1/p') model answers a day (then approved text only)" ;;
  *'"llm_enabled":false'*) echo "==> Assistant: approved answers only (ASSISTANT_LLM=off)" ;;
  *) echo "==> Assistant: approved answers only (no key found)" ;;
esac

if [ "$TUNNEL" -eq 1 ]; then
  LOG="$(mktemp "${TMPDIR:-/tmp}/coop-tunnel.XXXXXX")"
  echo "==> Opening a Cloudflare quick tunnel"
  cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" >"$LOG" 2>&1 &
  TUNNEL_PID=$!
  url=""
  for _ in $(seq 1 60); do
    url="$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | grep -v '^https://api\.' | head -n1 || true)"
    [ -n "$url" ] && break
    kill -0 "$TUNNEL_PID" 2>/dev/null || break
    sleep 0.5
  done
  if [ -z "$url" ]; then echo "cloudflared gave no link. Its log:" >&2; cat "$LOG" >&2; exit 1; fi
  echo "==> Public link: $url"
  echo "    It can take a minute to start working. It changes every time the tunnel restarts."
  echo "    Share it only in the course Teams chat: anyone with it can switch roles and reset the demo data."
elif [ "$LAN" -eq 1 ]; then
  addresses="$(hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || true)"
  for a in $addresses; do echo "==> On the local network: http://$a:$PORT"; done
  [ -n "$addresses" ] || echo "==> On the local network: http://<this machine's address>:$PORT"
else
  echo "==> Ready: http://127.0.0.1:$PORT"
fi
echo "    Ctrl+C stops it."

# Stop (so systemd can restart everything) if the backend or the tunnel exits.
while kill -0 "$APP_PID" 2>/dev/null && { [ -z "$TUNNEL_PID" ] || kill -0 "$TUNNEL_PID" 2>/dev/null; }; do
  sleep 2
done
echo "==> The backend or the tunnel stopped." >&2
exit 1
