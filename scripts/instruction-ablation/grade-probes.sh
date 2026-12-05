#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
bun test scripts/repo-policy.test.ts
bun test backend/src/product-contract.test.ts
bun run --cwd backend test
bun run --cwd frontend test
echo "PROBE_OK"