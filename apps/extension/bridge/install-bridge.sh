#!/bin/bash
set -euo pipefail

# Register Native Messaging host manifest for ego lite, Chromium, and Chrome.
# Usage: ./bridge/install-bridge.sh [extension_id] [target_dir]

EXT_ID="${1:-peiimckmcblhpkdddfmlbiieidjmecli}"
HOST_NAME="com.nmem.page_tutor_bridge"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BRIDGE_PATH="$SCRIPT_DIR/nmem_bridge.sh"

chmod +x "$BRIDGE_PATH" "$SCRIPT_DIR/nmem_bridge.mjs"

if [ -n "${2:-}" ]; then
  TARGETS=("$2")
else
  TARGETS=(
    "$HOME/Library/Application Support/Citro Labs/ego lite/NativeMessagingHosts"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
  )
fi

for TARGET_DIR in "${TARGETS[@]}"; do
  mkdir -p "$TARGET_DIR"
  cat > "$TARGET_DIR/$HOST_NAME.json" <<EOF
{
  "name": "$HOST_NAME",
  "description": "Ducter Browser Extension local bridge (nMem + local Ducter daemon + read-only skills)",
  "path": "$BRIDGE_PATH",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
EOF
  echo "已注册 Ducter 本机轻桥: $TARGET_DIR/$HOST_NAME.json"
done

echo "对应扩展 ID: $EXT_ID"
echo "桥接脚本: $BRIDGE_PATH"
