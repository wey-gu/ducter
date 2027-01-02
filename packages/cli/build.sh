#!/bin/sh
# Builds the single `ducter` binary with `bun build --compile`.
#   sh packages/cli/build.sh [outfile]          # default: packages/cli/dist/ducter
#   DUCTER_TARGET=bun-linux-x64 sh packages/cli/build.sh dist/ducter-linux-x64
# Bun is pinned to 1.4.4 (research/18: older Bun can't load parts of OAR). If the bun on PATH
# isn't that version, the pinned one is fetched with npx into npm's cache (nothing global).
set -eu
cd "$(dirname "$0")"

BUN_PIN=1.4.4
if [ -n "${DUCTER_BUN:-}" ]; then
  BUN="$DUCTER_BUN"
elif command -v bun >/dev/null 2>&1 && [ "$(bun --version)" = "$BUN_PIN" ]; then
  BUN=bun
else
  BUN="npx -y bun@$BUN_PIN"
fi

OUT="${1:-dist/ducter}"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
mkdir -p "$(dirname "$OUT")"

# D1318: for the computer it is built on, the program carries its code already compiled, so every `ducter` command, and every
# start of Ducter, begins about 0.25 s sooner (hel: 0.7 s until the first line); it is a third larger for it. Only the same
# system and processor: compiled for another one it would be thrown away at each start.
case "$(uname -s)" in Darwin) HOST=darwin ;; Linux) HOST=linux ;; *) HOST=other ;; esac
case "$(uname -m)" in arm64 | aarch64) HOST="bun-$HOST-arm64" ;; x86_64 | amd64) HOST="bun-$HOST-x64" ;; *) HOST=other ;; esac
READY=""
[ "${DUCTER_TARGET:-$HOST}" != "$HOST" ] || READY="--bytecode --format=esm"

# D684 (#270): extra bun --compile flags (the Windows exe's title, publisher and version)
# come from scripts/install.sh --windows through DUCTER_BUILD_FLAGS.
# shellcheck disable=SC2086
$BUN build --compile src/main.ts --outfile "$OUT" \
  --define "DUCTER_COMMIT=\"$COMMIT\"" \
  --define "DUCTER_BUILT=\"$(date -u +%F)\"" \
  ${DUCTER_TARGET:+--target=$DUCTER_TARGET} \
  $READY \
  ${DUCTER_BUILD_FLAGS:-}

echo "built $(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT") ($COMMIT)"
