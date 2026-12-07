#!/bin/sh
# Container entry point (Dockerfile): start the one backend process; on a new database, load DEMO_SCENARIO
# through the real reset endpoint, as `scripts/serve.sh --reset` does.
set -eu
mkdir -p "$(dirname "$APP_DB")"
NEW=0
[ -f "$APP_DB" ] || NEW=1
cd /srv/backend
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --workers 1 --proxy-headers --forwarded-allow-ips='*' &
PID=$!
trap 'kill -TERM "$PID" 2>/dev/null' TERM INT
if [ "$NEW" -eq 1 ] && [ -n "${DEMO_SCENARIO:-}" ]; then
  .venv/bin/python - <<PY
import time, urllib.request
for _ in range(60):
    try:
        urllib.request.urlopen(urllib.request.Request(
            "http://127.0.0.1:$PORT/api/demo/reset?scenario=$DEMO_SCENARIO", method="POST"), timeout=60)
        print("==> Loaded the '$DEMO_SCENARIO' demo scenario", flush=True)
        break
    except Exception:
        time.sleep(1)
else:
    print("==> Could not load the demo scenario; use the Demo menu to reset", flush=True)
PY
fi
# Keep a free Render service awake: it sleeps after 15 min without inbound traffic, and a request to its own
# public address (RENDER_EXTERNAL_URL, set by Render) comes back through Render's router, so it counts as a visit.
# KEEP_AWAKE_MINUTES=0 turns this off.
AWAKE_URL="${KEEP_AWAKE_URL:-${RENDER_EXTERNAL_URL:-}}"
if [ -n "$AWAKE_URL" ] && [ "${KEEP_AWAKE_MINUTES:-10}" != "0" ]; then
  .venv/bin/python - "$AWAKE_URL/api/demo/settings" "${KEEP_AWAKE_MINUTES:-10}" <<'PY' &
import sys, time, urllib.request
url, minutes = sys.argv[1], float(sys.argv[2])
print(f"==> Keep-awake: GET {url} every {minutes:g} min", flush=True)
while True:
    time.sleep(minutes * 60)
    try:
        status = urllib.request.urlopen(url, timeout=60).status
    except Exception as exc:
        status = repr(exc)
    print(f"==> Keep-awake ping: {status}", flush=True)
PY
fi
wait "$PID"
