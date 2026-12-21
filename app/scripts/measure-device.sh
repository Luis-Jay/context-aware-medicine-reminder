#!/usr/bin/env bash
# Table 15: CPU, battery, memory and background execution of the app on a
# physical Android phone, measured over adb while the app runs normally.
#
# Usage (from app/, phone connected by USB with USB debugging on, app open):
#   scripts/measure-device.sh <label> <minutes> [--doze]
# Examples:
#   scripts/measure-device.sh foreground 15     # app open on screen, engine running
#   scripts/measure-device.sh background 15     # press Home right after starting
#   scripts/measure-device.sh doze 15 --doze    # screen off + forced Doze (idle phone)
#
# What it records (results in app/benchmarks/device/<label>-<time>/):
#   CPU    % of the app process, sampled every 10 s from /proc (mean, SD, max),
#          given both as % of one core and % of the whole CPU.
#   Memory PSS from dumpsys meminfo, sampled every minute.
#   Battery Android's per-app estimate (batterystats, mAh) and the phone's
#          battery level at start and end. USB charging is switched off in
#          software for the run, so the phone drains as if unplugged.
#   Background  number of engine ticks (ENGINE_TICK, one per ~15 s) per minute,
#          which shows whether the engine keeps running off-screen.
#   Field test  any FIELD_TEST_RESULT lines printed by the in-app Field test
#          during the run are saved too.
# No pipefail: several pipes stop reading early (grep -m1, awk exit), which
# would otherwise count as a failure.
set -eu

LABEL=${1:?label, e.g. foreground}
MINUTES=${2:?minutes, e.g. 15}
DOZE=${3:-}
PKG=com.thesis.medreminder
ADB=${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}
INTERVAL=10

OUT="$(dirname "$0")/../benchmarks/device/${LABEL}-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
sh_() { "$ADB" shell "$@" | tr -d '\r'; }

[ "$("$ADB" get-state 2>/dev/null)" = "device" ] || { echo "No phone connected (adb devices is empty)."; exit 1; }
MODEL=$(sh_ getprop ro.product.model)
if echo "$MODEL" | grep -qiE 'sdk_gphone|emulator|generic'; then
  echo "This is an emulator ($MODEL). Table 15 needs a physical phone."; exit 1
fi
PID=$(sh_ pidof "$PKG" || true)
[ -n "$PID" ] || { echo "The app is not running. Open it on the phone first."; exit 1; }

CORES=$(sh_ nproc)
TCK=$(sh_ getconf CLK_TCK 2>/dev/null || echo 100); [ -n "$TCK" ] || TCK=100
UID_NUM=$(sh_ dumpsys package "$PKG" | grep -m1 -oE 'userId=[0-9]+' | cut -d= -f2)
UID_STR="u0a$((UID_NUM - 10000))"
{
  echo "label=$LABEL minutes=$MINUTES doze=${DOZE:-no}"
  echo "device=$(sh_ getprop ro.product.manufacturer) $MODEL, Android $(sh_ getprop ro.build.version.release) (API $(sh_ getprop ro.build.version.sdk)), cores=$CORES"
  echo "app pid=$PID uid=$UID_STR"
  echo "standby bucket at start: $(sh_ am get-standby-bucket "$PKG")"
} | tee "$OUT/info.txt"

cleanup() {
  sh_ dumpsys battery reset >/dev/null || true
  [ -n "$DOZE" ] && sh_ dumpsys deviceidle unforce >/dev/null || true
  [ -n "${LOGPID:-}" ] && kill "$LOGPID" 2>/dev/null || true
}
trap cleanup EXIT

# Battery: pretend to be unplugged and start the per-app accounting from zero.
sh_ dumpsys battery unplug >/dev/null
sh_ dumpsys batterystats --reset >/dev/null
LEVEL0=$(sh_ dumpsys battery | awk -F': ' '/ level:/{print $2; exit}')

"$ADB" logcat -c
"$ADB" logcat -v epoch ReactNativeJS:I '*:S' > "$OUT/logcat.txt" &
LOGPID=$!

if [ -n "$DOZE" ]; then
  echo "Turning the screen off and forcing Doze..."
  sh_ input keyevent KEYCODE_SLEEP >/dev/null || true
  sh_ dumpsys deviceidle force-idle >/dev/null
fi

proc_ticks() { sh_ cat "/proc/$PID/stat" | awk '{print $14 + $15}'; }
total_ticks() { sh_ head -1 /proc/stat | awk '{s=0; for (i=2;i<=NF;i++) s+=$i; print s}'; }
pss_kb() { sh_ dumpsys meminfo "$PKG" | awk '/TOTAL PSS:/{print $3; exit} /^ *TOTAL /{print $2; exit}'; }

echo "t_s,cpu_pct_one_core,cpu_pct_device" > "$OUT/cpu.csv"
echo "t_s,pss_kb" > "$OUT/memory.csv"
END=$(( $(date +%s) + MINUTES * 60 ))
START=$(date +%s)
P0=$(proc_ticks); T0=$(total_ticks); W0=$(date +%s)
echo "Recording for $MINUTES min (Ctrl-C stops early and still saves)..."
while [ "$(date +%s)" -lt "$END" ]; do
  sleep "$INTERVAL"
  if ! sh_ test -e "/proc/$PID"; then echo "The app process stopped (pid $PID)."; break; fi
  P1=$(proc_ticks); T1=$(total_ticks); W1=$(date +%s)
  NOW=$(( W1 - START ))
  # A failed adb read (e.g. the USB link drops) returns nothing; skip that sample
  # and measure the next one from the last good reading instead of from zero.
  if [ -z "$P1" ] || [ -z "$T1" ] || [ "$P1" -lt "$P0" ]; then echo "$NOW,skipped (adb read failed)" >> "$OUT/skipped.txt"; continue; fi
  awk -v p="$((P1 - P0))" -v t="$((T1 - T0))" -v w="$((W1 - W0))" -v hz="$TCK" -v now="$NOW" \
    'BEGIN { printf "%d,%.3f,%.3f\n", now, 100 * p / hz / w, (t > 0 ? 100 * p / t : 0) }' >> "$OUT/cpu.csv"
  if [ $((NOW % 60)) -lt "$INTERVAL" ]; then echo "$NOW,$(pss_kb)" >> "$OUT/memory.csv"; fi
  P0=$P1; T0=$T1; W0=$W1
  printf "\r  %d s / %d s" "$NOW" "$((MINUTES * 60))"
done
echo
ELAPSED_MIN=$(awk -v s="$(( $(date +%s) - START ))" 'BEGIN{printf "%.2f", s/60}')

LEVEL1=$(sh_ dumpsys battery | awk -F': ' '/ level:/{print $2; exit}')
sh_ dumpsys batterystats --charged "$PKG" > "$OUT/batterystats.txt" || true
APP_MAH=$(grep -m1 -iE "Uid $UID_STR: " "$OUT/batterystats.txt" | awk '{print $3}')
CAPACITY=$(grep -m1 -oE 'Capacity: [0-9]+' "$OUT/batterystats.txt" | awk '{print $2}')
echo "standby bucket at end: $(sh_ am get-standby-bucket "$PKG")" >> "$OUT/info.txt"
kill "$LOGPID" 2>/dev/null || true; wait "$LOGPID" 2>/dev/null || true; LOGPID=
grep -o 'FIELD_TEST_RESULT {.*}' "$OUT/logcat.txt" | sed 's/^FIELD_TEST_RESULT //' > "$OUT/field-test.jsonl" || true
TICKS=$(grep -c 'ENGINE_TICK' "$OUT/logcat.txt" || true)

stats() { awk -F, -v col="$1" 'NR>1 { v[++n]=$col; s+=$col; if ($col>m) m=$col } END {
  if (!n) { print "n/a"; exit } mean=s/n; for (i=1;i<=n;i++) ss+=(v[i]-mean)^2;
  printf "mean %.2f, SD %.2f, max %.2f (n=%d)", mean, (n>1?sqrt(ss/(n-1)):0), m, n }' "$2"; }

{
  echo
  echo "=== Table 15 values: $LABEL, $ELAPSED_MIN min ==="
  echo "CPU, % of one core:        $(stats 2 "$OUT/cpu.csv")"
  echo "CPU, % of whole device:    $(stats 3 "$OUT/cpu.csv")"
  echo "Memory (PSS, kB):          $(stats 2 "$OUT/memory.csv")"
  echo "Battery, app estimate:     ${APP_MAH:-n/a} mAh in $ELAPSED_MIN min$( [ -n "${APP_MAH:-}" ] && awk -v m="$APP_MAH" -v t="$ELAPSED_MIN" 'BEGIN{printf " (≈ %.2f mAh/hour)", m*60/t}')"
  echo "Battery capacity:          ${CAPACITY:-n/a} mAh"
  echo "Battery level:             $LEVEL0% -> $LEVEL1%"
  echo "Engine ticks:              $TICKS in $ELAPSED_MIN min (≈ 4 per minute when running)"
  echo "Field test results:        $(wc -l < "$OUT/field-test.jsonl" | tr -d ' ') (see field-test.jsonl)"
  echo "Saved in $OUT"
} | tee "$OUT/summary.txt"
