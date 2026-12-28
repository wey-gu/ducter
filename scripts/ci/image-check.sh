#!/bin/bash
# Runs Ducter's container image for real (design/box.md): scripts/ci/image-check.sh <image>
# Needs Docker and sudo (it makes folders of other owners). Used by ci.yml and before release.yml pushes.
set -euo pipefail # so never `| grep -q`: it hangs up early, and the command before it counts as failed
image=$1
work=$(mktemp -d)
name=ducter-image-check
port=17777
trap 'docker rm -f $name >/dev/null 2>&1 || true; sudo rm -rf "$work"' EXIT

fail() { echo "::error::image check: $1"; docker logs $name 2>&1 | tail -40 || true; exit 1; }
ok() { echo "ok: $1"; }
start() { # <folder> [docker flags…]
  local dir=$1; shift
  docker rm -f $name >/dev/null 2>&1 || true
  docker run -d --name $name -p $port:7777 -e DUCTER_MEMORY=off -v "$dir:/data" "$@" "$image" >/dev/null
  for _ in $(seq 90); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' $name)" = healthy ] && return
    [ "$(docker inspect -f '{{.State.Running}}' $name)" = true ] || break
    sleep 1
  done
  fail "not healthy in 90 s ($dir)"
}
# The code comes right after "ready", a moment after /health answers.
code() {
  for _ in $(seq 30); do
    docker logs $name 2>&1 | grep -oE '\b[A-Z2-9]{4}-[A-Z2-9]{4}\b' | tail -1 | grep . && return
    sleep 1
  done
  return 1
}
owned() { # <folder> <uid:gid>: every file in it is theirs
  local other
  other=$(sudo find "$1" ! \( -uid "${2%:*}" -gid "${2#*:}" \) | head -5)
  [ -z "$other" ] || fail "not owned by $2: $other"
  sudo test -d "$1/.ducter" || fail "no .ducter in $1"
}

# 1. The three owners. `docker exec` (root, by Docker's default) must leave nothing of root's either.
case_of() { # <what> <folder> <uid:gid> [docker flags…]
  local what=$1 dir=$2 who=$3; shift 3
  start "$dir" "$@"
  code >/dev/null || fail "$what: no code in the log"
  docker exec $name ducter pair >/dev/null || fail "$what: ducter pair"
  docker exec $name ducter doctor >"$work/doctor" 2>&1 || true
  ! grep -E '\bsudo\b|\bapt\b|apt-get|service install' "$work/doctor" || fail "$what: doctor says a line that can't be run here"
  grep -q "Checking this server" "$work/doctor" || fail "$what: doctor didn't run"
  # ssh stops at once for a user id with no name, and must look in /data/.ssh.
  docker exec -u "$who" $name ssh -G example.com | grep '/data/.ssh/known_hosts' >/dev/null || fail "$what: ssh as $who"
  docker exec -u "$who" $name git ls-remote --heads https://github.com/wey-gu/ducter.git main >/dev/null || fail "$what: git"
  owned "$dir" "$who"
  ok "$what: healthy, a code, every file $who's"
}
mkdir "$work/root" "$work/other" "$work/user"
sudo chown 0:0 "$work/root"
sudo chown 1234:1234 "$work/other"
sudo chown 4321:4321 "$work/user"
case_of "an empty folder of root's" "$work/root" 1000:1000
case_of "a folder of user 1234" "$work/other" 1234:1234 --read-only --tmpfs /tmp
case_of "user: set" "$work/user" 4321:4321 --user 4321:4321

# 2. A folder it can't write: one line with the fix, and nobody's files change hands.
mkdir "$work/shut" && echo mine >"$work/shut/mine" && sudo chown -R 0:0 "$work/shut" && sudo chmod 755 "$work/shut"
docker rm -f $name >/dev/null
if docker run --name $name -v "$work/shut:/data" "$image" >"$work/said" 2>&1; then fail "started on a folder it can't write"; fi
grep -q "chown ducter -R 1000:1000 /data" "$work/said" || fail "no fixing line: $(cat "$work/said")"
[ "$(wc -l <"$work/said")" = 1 ] || fail "more than one line: $(cat "$work/said")"
[ "$(sudo stat -c %u "$work/shut/mine")" = 0 ] || fail "it changed the owner of someone's file"
ok "a folder it can't write is one line"

# 3. A replaced container is the same Ducter: the device still connected, so no code; no question asked.
start "$work/root"
token=$(curl -fsS -H 'content-type: application/json' -d "{\"code\":\"$(code)\",\"name\":\"check\"}" http://127.0.0.1:$port/pair | jq -er .token)
# Only the container itself needs no code: what comes through the published port is a stranger.
answer() { curl -s -o /dev/null -w '%{http_code}' "$@" http://127.0.0.1:$port/nothing-here; }
[ "$(answer)" = 401 ] || fail "someone without a code isn't turned away"
[ "$(answer -H "authorization: Bearer $token")" != 401 ] || fail "the connected device isn't let in"
from=$(date +%s)
docker stop -t 30 $name >/dev/null
took=$(($(date +%s) - from))
[ "$took" -lt 10 ] || fail "took $took s to stop"
[ "$(docker inspect -f '{{.State.ExitCode}}' $name)" != 137 ] || fail "killed, not stopped"
ok "stopped in $took s"
docker rm $name >/dev/null
start "$work/root"
for _ in $(seq 30); do docker logs $name 2>&1 | grep "is ready" >/dev/null && break; sleep 1; done
docker logs $name 2>&1 | grep "is ready" >/dev/null || fail "the new container never says ready"
if docker logs $name 2>&1 | grep -E '\b[A-Z2-9]{4}-[A-Z2-9]{4}\b' >/dev/null; then fail "the new container forgot its device"; fi
docker exec $name ducter devices | grep check >/dev/null || fail "the device is gone after a new container"
ok "a new container on the same folder is the same Ducter"

# 4. It knows how it updates.
docker exec $name ducter update --check --json | jq -e '.devices[0].how == "image"' >/dev/null || fail "ducter update doesn't know it is an image"
ok "updates by a new image"
