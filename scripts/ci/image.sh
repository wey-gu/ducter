#!/bin/sh
# Builds Ducter's container image (docker/Dockerfile) from Linux bundles already built:
#   scripts/ci/image.sh <dir holding linux-x64/ducter and linux-arm64/ducter> <version> <buildx flags…>
# e.g. … --platform linux/amd64 --load --tag ducter:check
set -eu
linux=$1 version=$2
shift 2
root=$(cd "$(dirname "$0")/../.." && pwd)
bundle=$(mktemp -d)
trap 'rm -rf "$bundle"' EXIT
mkdir "$bundle/amd64" "$bundle/arm64"
cp "$linux/linux-x64/ducter" "$bundle/amd64/ducter"
cp "$linux/linux-arm64/ducter" "$bundle/arm64/ducter"
# No provenance: it shows up as a third, unknown CPU in a NAS's own image list.
docker buildx build --build-context "bundle=$bundle" --provenance=false \
  --build-arg "VERSION=$version" --build-arg "REVISION=${GITHUB_SHA:-}" "$@" "$root/docker"
