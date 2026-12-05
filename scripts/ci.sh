#!/usr/bin/env bash
# The tests. The quick suite by default: type check, unit tests, and the browser smoke tests.
#   --full    every test: all unit tests and every browser test, also the GitHub Pages build
set -euo pipefail
cd "$(dirname "$0")/.."

full=0
for arg in "$@"; do
  case "$arg" in
    --full) full=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

# Firefox has no WebGL unless it has a display, so give it a virtual one when possible.
playwright=(npx playwright test)
if [ -z "${DISPLAY:-}" ] && command -v xvfb-run >/dev/null; then
  playwright=(xvfb-run -a -s "-screen 0 1366x768x24" "${playwright[@]}")
fi

npm run --silent typecheck
npx vitest run
if [ "$full" = "1" ]; then
  "${playwright[@]}"
else
  "${playwright[@]}" --grep @smoke
fi
echo "CI passed."
if [ -z "${DISPLAY:-}" ] && ! command -v xvfb-run >/dev/null; then
  echo "Firefox WebGL tests were skipped: xvfb is not installed. To run them: WITH_SYSTEM_DEPS=1 scripts/install.sh"
fi
