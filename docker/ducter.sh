#!/bin/sh
# `ducter` in the container image: the real one, run as whoever owns /data.
#
# It is how the container starts and what `docker compose exec ducter ducter …` runs, so neither
# leaves root's files in the person's folder. An empty folder of root's (one Docker just made) goes
# to user 1000. With `user:` set it is already someone else, and changes nothing.
set -eu
data=/data
ducter=/usr/local/lib/ducter/ducter

say() { # <en> <zh>
  case "${DUCTER_LOCALE:-}" in zh*) printf '%s\n' "$2" ;; *) printf '%s\n' "$1" ;; esac >&2
}

uid=$(id -u) gid=$(id -g)
if [ "$uid" = 0 ]; then
  uid=$(stat -c %u "$data") gid=$(stat -c %g "$data")
  if [ "$uid" = 0 ]; then
    uid=1000 gid=1000
    [ -n "$(ls -A "$data")" ] || chown "$uid:$gid" "$data" 2>/dev/null || true
  fi
  # Ids past the ones /etc/passwd has (a company's directory); a read-only system goes without.
  getent passwd "$uid" >/dev/null ||
    { echo "ducter:x:$uid:$gid:Ducter:$data:/bin/bash" >>/etc/passwd; } 2>/dev/null || true
  set -- setpriv --reuid "$uid" --regid "$gid" --clear-groups "$ducter" "$@"
  as="setpriv --reuid $uid --regid $gid --clear-groups"
else
  set -- "$ducter" "$@"
  as=
fi

for d in "$data" "$data/.ducter"; do
  # shellcheck disable=SC2086 # $as is words, or nothing
  if [ -e "$d" ] && ! $as test -w "$d"; then
    fix="docker compose run --rm --user 0 --entrypoint chown ducter -R $uid:$gid $data"
    say "Ducter can't write to its folder ($d) as user $uid. Run this once, then start it again: $fix" \
      "Ducter 写不了它的文件夹（$d，用户 $uid）。运行一次下面这行，再启动：$fix"
    exit 1
  fi
done

case " $* " in *" up "*)
  mountpoint -q "$data" || say "Nothing is mounted at $data: everything here goes away with this container. Add  volumes: [\"./ducter:$data\"]" \
    "$data 没有挂载文件夹：换掉这个容器，里面的一切就没了。加上  volumes: [\"./ducter:$data\"]" ;;
esac

exec "$@"
