#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"
NODE_BIN="$(command -v node || echo /opt/homebrew/bin/node)"
exec "$NODE_BIN" "$SCRIPT_DIR/nmem_bridge.mjs"
