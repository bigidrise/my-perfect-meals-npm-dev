#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

cd "$(git rev-parse --show-toplevel)"

lock="scripts/checksums/responsive-modal-gate.lock"

fingerprint() {
  {
    sha256sum scripts/run-responsive-modal-tests.sh
    git ls-files -z -- \
      client/src \
      client/e2e/modal-responsive.spec.ts \
      client/vite.config.ts \
      client/tailwind.config.ts \
      tailwind.config.ts \
      playwright.config.ts \
      package.json package-lock.json \
      shared server \
      scripts/database-safety |
      sort -z |
      xargs -0 -r sha256sum
  } | sha256sum | awk '{print $1}'
}

current="$(fingerprint)"

if [[ "${1:-}" == "--check" ]]; then
  test -s "$lock"
  grep -Fxq "fingerprint=$current" "$lock"
  echo "Responsive modal fingerprint verified"
  exit 0
fi

test "$#" -eq 0

node scripts/database-safety/verify.cjs

./node_modules/.bin/playwright test \
  client/e2e/modal-responsive.spec.ts \
  --workers=1 \
  --reporter=list

test "$current" = "$(fingerprint)"

mkdir -p "$(dirname "$lock")"

printf 'fingerprint=%s\ntimestamp=%s\n' \
  "$current" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$lock"

echo "RESPONSIVE MODAL GATE PASSED"
