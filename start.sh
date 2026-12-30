#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p logs

echo "=== Blender Motion Studio Launcher ==="

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required (3.9+). Install Python 3 first."
  exit 1
fi

if [ ! -d ".venv" ]; then
  echo "[1/3] Creating virtual environment (.venv)..."
  python3 -m venv .venv
fi

# shellcheck disable=SC1091
source .venv/bin/activate

echo "[2/3] Checking Python dependencies..."
python -m pip install -q --upgrade pip
python -m pip install -q -r requirements-local.txt

echo "[3/3] Checking Blender 5.0+ and FFmpeg..."
python skill/scripts/doctor.py || true

PORT="${PORT:-8765}"
URL="http://127.0.0.1:${PORT}"

(
  sleep 2
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
) &

STOP_REQUESTED=0
trap 'STOP_REQUESTED=1; echo "[launcher] Stopping server..."; exit 0' INT TERM

echo ""
echo "Starting Blender Motion Studio at ${URL} (auto-restart watchdog enabled)"
echo "Logs: logs/server.log | Press Ctrl+C to stop."

while [ "$STOP_REQUESTED" -eq 0 ]; do
  set +e
  python -m uvicorn server:app --host 127.0.0.1 --port "$PORT"
  RC=$?
  set -e
  if [ "$STOP_REQUESTED" -eq 1 ] || [ "$RC" -eq 0 ] || [ "$RC" -eq 130 ]; then
    break
  fi
  echo "$(date -Iseconds) [WATCHDOG] server exited with code $RC; restarting in 2s..." | tee -a logs/server.log
  sleep 2
done
