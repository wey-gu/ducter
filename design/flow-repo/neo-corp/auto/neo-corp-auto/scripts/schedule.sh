#!/bin/sh
# schedule.sh: put one Auto on this computer's own clock, list them, or stop one. POSIX sh.
#
#   schedule.sh add  <name> "<min> <hour> * * <weekdays>" <runner command...>
#   schedule.sh list
#   schedule.sh stop <name>
#
# add writes ~/auto/.run/<name>.sh (this PATH, then the command; the round's whole tool list is in it),
# then a LaunchAgent on macOS (runs at the next wake if the Mac slept through the time) or a crontab line
# elsewhere (skipped while asleep). Output goes to ~/auto/logs/<name>.log. The time is this computer's.
# <weekdays> is * or numbers (0 or 7 Sunday … 6), lists and ranges: 1-5, 1,3,5. Minute and hour: numbers.
# NEO_CORP_DRY=1 prints what it would do and changes nothing. AUTO_HOME moves ~/auto.
set -eu
home=${AUTO_HOME:-$HOME/auto}
die() { printf 'schedule.sh: %s\n' "$*" >&2; exit 1; }
run() { if [ "${NEO_CORP_DRY:-}" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi; }
label() { printf 'co.neo-corp.auto.%s' "$1"; }
plist() { printf '%s/Library/LaunchAgents/%s.plist' "$HOME" "$(label "$1")"; }
mac() { [ "$(uname -s)" = Darwin ]; }
tag() { printf '# neo-corp auto %s' "$1"; }

days() { # expand a weekday field to numbers 0-6, one per line
  printf '%s\n' "$1" | tr ',' '\n' | while IFS=- read -r a b; do
    [ -n "$a" ] || continue; [ -n "${b:-}" ] || b=$a
    case "$a$b" in *[!0-9]*) die "weekdays must be numbers, lists or ranges: $1" ;; esac
    i=$a; while [ "$i" -le "$b" ]; do echo $((i % 7)); i=$((i + 1)); done
  done | sort -u
}

case "${1:-}" in
add)
  [ $# -ge 4 ] || die 'add <name> "<min> <hour> * * <weekdays>" <runner command...>'
  name=$2; spec=$3; shift 3
  printf '%s' "$name" | grep -Eqx '[a-z0-9][a-z0-9-]*' || die "name: lowercase letters, digits, -"
  set -f; read -r mi hr dom mon dow <<EOF
$spec
EOF
  set +f
  case "$dow" in '*'|*[!0-9,-]*) [ "$dow" = '*' ] || die "weekdays must be *, numbers, lists or ranges: $dow" ;; esac
  case "$mi$hr" in ''|*[!0-9]*) die "minute and hour must be numbers: $spec" ;; esac
  [ "$dom$mon" = '**' ] || die "day of month and month must be *: $spec"
  runner=$home/.run/$name.sh; log=$home/logs/$name.log
  run mkdir -p "$home/.run" "$home/logs"
  if [ "${NEO_CORP_DRY:-}" = 1 ]; then printf '+ write %s: PATH=%s; %s\n' "$runner" "$PATH" "$*"
  else { printf '#!/bin/sh\n# %s: one round, started by this computer'"'"'s clock. Stop: schedule.sh stop %s\n' "$name" "$name"
         printf 'PATH=%s; export PATH\n' "'$PATH'"; printf '%s\n' "$*"; } > "$runner"; chmod 700 "$runner"; fi
  if mac; then
    p=$(plist "$name"); ints=
    if [ "$dow" = '*' ]; then ints="<dict><key>Hour</key><integer>$hr</integer><key>Minute</key><integer>$mi</integer></dict>"
    else for d in $(days "$dow"); do
      ints="$ints<dict><key>Weekday</key><integer>$d</integer><key>Hour</key><integer>$hr</integer><key>Minute</key><integer>$mi</integer></dict>"
    done; fi
    x="<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">
<plist version=\"1.0\"><dict>
<key>Label</key><string>$(label "$name")</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>$runner</string></array>
<key>StartCalendarInterval</key><array>$ints</array>
<key>StandardOutPath</key><string>$log</string><key>StandardErrorPath</key><string>$log</string>
</dict></plist>"
    run mkdir -p "$HOME/Library/LaunchAgents"
    if [ "${NEO_CORP_DRY:-}" = 1 ]; then printf '+ write %s:\n%s\n' "$p" "$x"; else printf '%s\n' "$x" > "$p"; fi
    run launchctl bootout "gui/$(id -u)/$(label "$name")" 2>/dev/null || true
    run launchctl bootstrap "gui/$(id -u)" "$p"
  else
    line="$mi $hr * * $dow /bin/sh '$runner' >> '$log' 2>&1 $(tag "$name")"
    if [ "${NEO_CORP_DRY:-}" = 1 ]; then printf '+ crontab: %s\n' "$line"
    else { crontab -l 2>/dev/null | grep -vF "$(tag "$name")" || true; echo "$line"; } | crontab -; fi
  fi
  echo "scheduled $name: $spec (this computer's time); log $log; stop: schedule.sh stop $name" ;;
list)
  if mac; then launchctl list 2>/dev/null | grep 'co\.neo-corp\.auto\.' || echo "none"
  else crontab -l 2>/dev/null | grep -F '# neo-corp auto ' || echo "none"; fi ;;
stop)
  [ $# -eq 2 ] || die "stop <name>"; name=$2
  if mac; then run launchctl bootout "gui/$(id -u)/$(label "$name")" 2>/dev/null || true; run rm -f "$(plist "$name")"
  else if [ "${NEO_CORP_DRY:-}" = 1 ]; then echo "+ crontab: remove $(tag "$name")"
       else { crontab -l 2>/dev/null | grep -vF "$(tag "$name")" || true; } | crontab -; fi; fi
  run rm -f "$home/.run/$name.sh"
  echo "stopped $name; its folder, records and log stay" ;;
*) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; [ "${1:-}" = -h ] || [ "${1:-}" = --help ] ;;
esac
