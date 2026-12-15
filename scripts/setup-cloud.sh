#!/usr/bin/env bash
# Run from a fresh Linux checkout when preparing a reusable cloud environment.
set -eo pipefail
cd "$(dirname "$0")/.."

if [[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != 24 ]]; then
  nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [[ ! -s "$nvm_script" ]]; then
    echo "Select Node.js 24 in the environment and run setup again." >&2
    exit 1
  fi
  source "$nvm_script" --no-use
  nvm install 24
  nvm use 24
fi

python3 --version
case "${1:-}" in
  --system-chromium)
    # Codex Cloud provides Chromium, a restricted home directory and no apt access.
    system_browser=$(command -v chromium) || { echo 'System Chromium required.' >&2; exit 1; }
    export PLAYWRIGHT_BROWSERS_PATH=0 HARMONIOUS_PREVIEW_TRANSPORT=http
    export XDG_CONFIG_HOME="$PWD/.wrangler/config" WRANGLER_SEND_METRICS=false
    npm ci --include=dev --no-audit --no-fund --cache "$PWD/build/npm-cache"
    browser=$(node -p "require('playwright').chromium.executablePath()")
    mkdir -p "$(dirname "$browser")"
    ln -s "$system_browser" "$browser"
    ;;
  '')
    npm ci --include=dev --no-audit --no-fund
    node node_modules/playwright/cli.js install --with-deps chromium
    ;;
  *) echo 'Usage: bash scripts/setup-cloud.sh [--system-chromium]' >&2; exit 2 ;;
esac
HARMONIOUS_BROWSER=chromium node scripts/verify.mjs --preflight
python3 scripts/export-standalone.py
