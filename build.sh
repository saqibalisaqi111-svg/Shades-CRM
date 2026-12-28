#!/usr/bin/env sh
# Build the single-page frontend and run both verification test suites.
set -eu
cd "$(dirname "$0")"

PYTHON_BIN="python3"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
    PYTHON_BIN="python"
fi

echo "==> Checking Python version..."
"$PYTHON_BIN" -c "import sys; assert sys.version_info >= (3, 9), f'Python 3.9+ required, got {sys.version}'; print('Python', sys.version.split()[0])"

echo "==> Building app/index.html..."
"$PYTHON_BIN" app/build.py

echo "==> Running server integration tests..."
"$PYTHON_BIN" tests/test_server.py

echo "==> Running property & invariant proof tests..."
"$PYTHON_BIN" tests/test_property_invariants.py

echo "==> Build & verification passed."
