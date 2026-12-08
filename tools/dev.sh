#!/usr/bin/env bash
set -euo pipefail

# Start The Bench locally: FastAPI on :8000 and Vite on :5173.
# Reuses a process that already is this app. Refuses a foreign occupant of :8000.
# Does not steal :5173 if something is already serving there.

if ! REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)"; then
  REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fi
cd "$REPO_ROOT"

API_URL="${VITE_API_URL:-http://127.0.0.1:8000}"
FRONT_URL="http://127.0.0.1:5173"
if command -v python3 >/dev/null; then
  PROBE=(python3 "$REPO_ROOT/tools/probe_backend.py")
else
  PROBE=(uv run --project "$REPO_ROOT/backend" python "$REPO_ROOT/tools/probe_backend.py")
fi

started_backend=0
started_frontend=0
backend_pid=""
frontend_pid=""

cleanup() {
  if [[ "$started_backend" -eq 1 && -n "$backend_pid" ]]; then
    kill "$backend_pid" 2>/dev/null || true
  fi
  if [[ "$started_frontend" -eq 1 && -n "$frontend_pid" ]]; then
    kill "$frontend_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

backend_kind="$("${PROBE[@]}" "$API_URL")"
case "$backend_kind" in
  foreign)
    printf '%s\n' \
      "Port 8000 is in use, but it is not The Bench." \
      "A typical thief is python -m http.server. /health should be JSON {\"status\":\"ok\"}." \
      "See who: lsof -nP -iTCP:8000 -sTCP:LISTEN" \
      "Kill that process, then run ./tools/dev.sh again." \
      "Or start FastAPI yourself: cd backend && uv run uvicorn main:app --reload" \
      >&2
    exit 1
    ;;
  bench)
    echo "Backend already running at $API_URL"
    ;;
  free)
    echo "Starting uvicorn at $API_URL"
    (
      cd "$REPO_ROOT/backend"
      uv run uvicorn main:app --reload --host 127.0.0.1 --port 8000
    ) &
    backend_pid=$!
    started_backend=1
    ready=0
    for _ in $(seq 1 60); do
      if ! kill -0 "$backend_pid" 2>/dev/null; then
        echo "uvicorn exited before /health came up" >&2
        exit 1
      fi
      if [[ "$("${PROBE[@]}" "$API_URL")" == "bench" ]]; then
        ready=1
        break
      fi
      sleep 0.5
    done
    if [[ "$ready" -ne 1 ]]; then
      echo "Timed out waiting for $API_URL/health" >&2
      exit 1
    fi
    ;;
  *)
    echo "Unexpected probe result: $backend_kind" >&2
    exit 1
    ;;
esac

frontend_kind="$("${PROBE[@]}" "$FRONT_URL" frontend)"
case "$frontend_kind" in
  occupied)
    echo "Vite already running at $FRONT_URL"
    ;;
  free)
    if [[ ! -f "$REPO_ROOT/frontend/node_modules/vite/bin/vite.js" ]]; then
      echo "frontend/node_modules is missing. Run: cd frontend && bun install" >&2
      exit 1
    fi
    echo "Starting Vite at $FRONT_URL"
    (
      cd "$REPO_ROOT/frontend"
      bun --bun ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173
    ) &
    frontend_pid=$!
    started_frontend=1
    ;;
  *)
    echo "Unexpected frontend probe result: $frontend_kind" >&2
    exit 1
    ;;
esac

echo "API  $API_URL/health"
echo "SPA  $FRONT_URL/"

if [[ "$started_backend" -eq 0 && "$started_frontend" -eq 0 ]]; then
  echo "Nothing to start."
  exit 0
fi

wait
