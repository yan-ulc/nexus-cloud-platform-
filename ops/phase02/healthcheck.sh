#!/usr/bin/env bash
set -euo pipefail

api_url="${NEXUS_API_URL:-http://127.0.0.1:8081}"
frontend_url="${NEXUS_FRONTEND_URL:-http://127.0.0.1}"

check() {
  local name="$1" url="$2" expected="$3"
  local body
  body="$(curl --fail --silent --show-error --max-time 5 "$url")"
  if [[ "$body" != *"$expected"* ]]; then
    echo "FAIL $name: unexpected response"
    exit 1
  fi
  echo "PASS $name"
}

check "api-health" "$api_url/health" '"status":"ok"'
check "api-ready" "$api_url/ready" '"status":"ready"'
check "api-metrics" "$api_url/metrics" 'http_requests_total'
curl --fail --silent --show-error --max-time 5 "$frontend_url/" >/dev/null
echo "PASS frontend"
