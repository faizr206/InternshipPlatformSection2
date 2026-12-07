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
wait "$PID"
