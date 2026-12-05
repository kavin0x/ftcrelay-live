#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Non-production so seedAdmin uses dev defaults when ADMIN_PASSWORD is unset
export NODE_ENV="${NODE_ENV:-development}"

ADMIN_EMAIL="${ADMIN_EMAIL:-admin@ftcrelay.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-admin-change-me}"
BACKEND_PORT="${PORT:-4000}"
FRONTEND_URL="${FRONTEND_URL:-http://localhost:5173}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

stop_port_listeners() {
  local port=$1
  local pids
  pids=$(lsof -ti "tcp:${port}" -sTCP:LISTEN 2>/dev/null || true)
  if [[ -z "${pids}" ]]; then
    return 0
  fi
  echo "Stopping existing listener on port ${port} (PID(s): ${pids//$'\n'/ })..."
  # shellcheck disable=SC2086
  kill ${pids} 2>/dev/null || true
  sleep 0.3
  pids=$(lsof -ti "tcp:${port}" -sTCP:LISTEN 2>/dev/null || true)
  if [[ -n "${pids}" ]]; then
    # shellcheck disable=SC2086
    kill -9 ${pids} 2>/dev/null || true
  fi
}

stop_port_listeners "${BACKEND_PORT}"
stop_port_listeners "${FRONTEND_PORT}"

echo "=============================================="
echo " FTCRelay — local dev"
echo "=============================================="
echo ""
echo "Default admin credentials:"
echo "  Email:    ${ADMIN_EMAIL}"
echo "  Password: ${ADMIN_PASSWORD}"
echo ""
echo "  (Set ADMIN_EMAIL / ADMIN_PASSWORD to override.)"
echo ""
echo "Services:"
echo "  GraphQL:  http://127.0.0.1:${BACKEND_PORT}/graphql"
echo "  Frontend: ${FRONTEND_URL}"
echo ""
echo "Press Ctrl+C to stop both servers."
echo "=============================================="
echo ""

cleanup() {
  trap - EXIT INT TERM
  if [[ -n "${BACKEND_PID:-}" ]]; then
    kill "${BACKEND_PID}" 2>/dev/null || true
  fi
  if [[ -n "${FRONTEND_PID:-}" ]]; then
    kill "${FRONTEND_PID}" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

cd "${ROOT}/backend"
bun run start &
BACKEND_PID=$!

cd "${ROOT}/frontend"
bun run dev &
FRONTEND_PID=$!

if ! wait -n "${BACKEND_PID}" "${FRONTEND_PID}" 2>/dev/null; then
  wait 2>/dev/null || true
  exit 1
fi