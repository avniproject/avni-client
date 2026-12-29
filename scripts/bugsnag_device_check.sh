#!/usr/bin/env bash
# Checks on an emulator that crashes, freezes and JS errors reach Bugsnag once each, and that logged errors do not.
# Usage: make bugsnag-device-check   (SKIP_BUILD=1 reuses the installed debug build; ANDROID_SERIAL picks the device)
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP=$ROOT/packages/openchs-android
PKG=com.openchsclient
PORT=${BUGSNAG_CHECK_PORT:-9339}
ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"; [ -x "$ADB" ] || ADB=adb
export ANDROID_SERIAL=${ANDROID_SERIAL:-$("$ADB" devices | awk '/^emulator-[0-9]+\tdevice/{print $1; exit}')}
[ -n "$ANDROID_SERIAL" ] || { echo "No emulator found. Start one, or set ANDROID_SERIAL."; exit 2; }

WORK=$(mktemp -d); EVENTS=$WORK/events.jsonl; CONFIG=$APP/src/framework/Config.js; METRO=$APP/metro.config.js
BUNDLE=$APP/android/app/src/debug/assets/index.android.bundle
RECEIVER_PID=; RUN_ID=$(date +%s)$$; CRASH_DIALOG_SETTING=
# The run changes these files; cleanup puts each back as it was, or removes it if it was not there.
SAVED=("$CONFIG" "$METRO" "$BUNDLE"); BUNDLE_DIR_EXISTED=$([ -d "$(dirname "$BUNDLE")" ] && echo 1)
for i in "${!SAVED[@]}"; do [ -f "${SAVED[$i]}" ] && cp "${SAVED[$i]}" "$WORK/saved-$i"; done
# Puts the crash dialog developer setting back as it was before the Java case.
restore_crash_dialog() {
  case "$CRASH_DIALOG_SETTING" in
    '') ;;
    null) "$ADB" shell settings delete secure show_first_crash_dialog_dev_option >/dev/null 2>&1 ;;
    *) "$ADB" shell settings put secure show_first_crash_dialog_dev_option "$CRASH_DIALOG_SETTING" >/dev/null 2>&1 ;;
  esac
  CRASH_DIALOG_SETTING=
}
cleanup() {
  for i in "${!SAVED[@]}"; do
    if [ -f "$WORK/saved-$i" ]; then cp "$WORK/saved-$i" "${SAVED[$i]}"; else rm -f "${SAVED[$i]}"; fi
  done
  [ -n "$BUNDLE_DIR_EXISTED" ] || rmdir "$(dirname "$BUNDLE")" 2>/dev/null
  "$ADB" shell "run-as $PKG rm -f files/bugsnag-endpoint" >/dev/null 2>&1
  "$ADB" reverse --remove "tcp:$PORT" >/dev/null 2>&1
  restore_crash_dialog
  [ -n "$RECEIVER_PID" ] && { kill "$RECEIVER_PID"; wait "$RECEIVER_PID"; } 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "Device $ANDROID_SERIAL. Release stage staging, so Bugsnag sends; reports go to a local receiver on :$PORT."
(cd "$ROOT" && make -s as_staging metro_config flavor=generic) >/dev/null || exit 2
if [ -z "${SKIP_BUILD:-}" ]; then
  echo "Building and installing the generic debug APK, with its dev JS bundle inside so Metro is not needed..."
  mkdir -p "$(dirname "$BUNDLE")"
  (cd "$APP" && npx react-native bundle --platform android --dev true --entry-file index.android.js \
      --bundle-output "$BUNDLE" --assets-dest "$WORK/assets" >/dev/null) || exit 2
  ABI=$("$ADB" shell getprop ro.product.cpu.abi | tr -d '\r')
  (cd "$APP/android" && ./gradlew -q assembleGenericDebug -PreactNativeArchitectures="$ABI") || exit 2
  "$ADB" install -r "$APP/android/app/build/outputs/apk/generic/debug/app-generic-$ABI-debug.apk" >/dev/null ||
    { echo "Install failed. If the device is short of space, 'adb uninstall $PKG' (this deletes the app's data) and rerun."; exit 2; }
fi
curl -s localhost:8081/status | grep -q running && echo "Metro is running, so the app loads JS from it instead of the APK; stop Metro to check the APK's own JS."
"$ADB" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null || { echo "adb reverse tcp:$PORT failed."; exit 2; }
python3 "$ROOT/scripts/bugsnag_check_receiver.py" "$PORT" "$EVENTS" & RECEIVER_PID=$!
# Answers 200 on /health once it is listening; anything else means the port is taken or the receiver died.
# Also checks the device can still reach it through adb reverse.
receiver_up() {
  kill -0 "$RECEIVER_PID" 2>/dev/null && [ "$(curl -s -m 2 -o /dev/null -w '%{http_code}' "localhost:$PORT/health")" = 200 ] &&
    "$ADB" reverse --list | grep -q "tcp:$PORT"
}
for _ in $(seq 1 10); do receiver_up && break; sleep 0.5; done
receiver_up || { echo "The local receiver is not answering on :$PORT (is the port in use?)."; exit 2; }
"$ADB" shell "run-as $PKG sh -c 'mkdir -p files && echo http://localhost:$PORT > files/bugsnag-endpoint'" || exit 2

# A leftover "not responding" dialog would take the key presses meant to freeze the app.
launch() {
  "$ADB" shell am force-stop $PKG; "$ADB" shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
  "$ADB" logcat -c; "$ADB" shell am start -n "$PKG/.MainActivity" >/dev/null
  for _ in $(seq 1 180); do
    if "$ADB" logcat -d -s ReactNativeJS:I | grep -q 'Bugsnag: Successfully initialized'; then
      sleep 3
      "$ADB" logcat -d -s AvniCrashCheck:I | grep -q "Bugsnag reports go to http://localhost:$PORT" && return 0
      echo "  The app did not point Bugsnag at the local receiver (see logcat tag AvniCrashCheck)"; return 1
    fi
    sleep 1
  done
  echo "  Bugsnag JS did not start within 3 minutes"; return 1
}
send() { "$ADB" shell am broadcast -n "$PKG/$PKG.CrashCheckReceiver" --es case "$1" --es id "$RUN_ID" >/dev/null; }
events() { python3 -c 'import json,sys
rows=[json.loads(l) for l in open(sys.argv[1])] if __import__("os").path.exists(sys.argv[1]) else []
print(", ".join("%s%s" % (r["errorClass"], "" if r["unhandled"] else " (handled)") for r in rows) or "none")' "$EVENTS"; }
count() { [ -f "$EVENTS" ] || { echo 0; return; }; grep -c -- "$1" "$EVENTS" || true; }
# Outside dev, the app writes console output to its own log file rather than logcat.
# Each line carries this run's id, so lines from earlier runs are not counted.
runs() { "$ADB" shell "run-as $PKG cat files/logs/avni.log 2>/dev/null" | grep -c "AvniCrashCheck: running $1 $RUN_ID" || true; }
total() { [ -f "$EVENTS" ] && wc -l < "$EVENTS" | tr -d ' ' || echo 0; }
# Waits for the first report, then a little longer so a duplicate would show too.
await_report() { for _ in $(seq 1 40); do [ "$(total)" -gt 0 ] && break; sleep 1; done; sleep 5; }

FAILED=0
result() {  # <case> <expected> <ok 0|1>
  local verdict=PASS; [ "$3" = 0 ] || { verdict=FAIL; FAILED=1; }
  printf '%-22s %-40s %-40s %s\n' "$1" "$2" "$(events)" "$verdict"
}
printf '\n%-22s %-40s %-40s %s\n' CASE EXPECTED ACTUAL RESULT

: > "$EVENTS"; launch && { send native; sleep 3; launch; await_report; }
[ "$(total)" = 1 ] && [ "$(count '"SIGSEGV"')" = 1 ]; result "Native crash" "1 SIGSEGV, sent on next launch" $?

# Android's crash dialog keeps the crashed process alive and frozen; Bugsnag would report that as an ANR without the
# filter in BugsnagInitializer. Whether the dialog shows varies, so the developer setting makes it show every time,
# and the case fails unless it did.
CRASH_DIALOG_SETTING=$("$ADB" shell settings get secure show_first_crash_dialog_dev_option | tr -d '\r')
"$ADB" shell settings put secure show_first_crash_dialog_dev_option 1
: > "$EVENTS"; DIALOG=0; launch && {
  send java; sleep 2
  # Captured before grep: with pipefail, grep -q closing the pipe early could fail the pipeline.
  WINDOWS=$("$ADB" shell dumpsys window); grep -q "Application Error: $PKG" <<<"$WINDOWS" && DIALOG=1
  for _ in 1 2 3 4; do "$ADB" shell input keyevent KEYCODE_DPAD_DOWN; sleep 2; done
  # The crash is already counted, so wait a fixed time for an ANR the relaunch might still send.
  # If the relaunch fails, a stored ANR is never sent, so the case must fail.
  await_report; launch || DIALOG=0; sleep 15; }
restore_crash_dialog
[ "$DIALOG" = 1 ] && [ "$(total)" = 1 ] && [ "$(count 'AvniCrashCheck: Java crash')" = 1 ]
result "Java crash + dialog" "1 RuntimeException, no ANR" $?

: > "$EVENTS"; launch && {
  send freeze; sleep 2
  for _ in 1 2 3; do "$ADB" shell input keyevent KEYCODE_DPAD_DOWN; sleep 2; done
  await_report; }
[ "$(total)" = 1 ] && [ "$(count '"ANR"')" = 1 ]; result "Freeze (20 s + input)" "1 ANR" $?

: > "$EVENTS"; launch && { send js; await_report; }
[ "$(total)" = 1 ] && [ "$(count 'AvniCrashCheck: JS crash')" = 1 ] && [ "$(count '"unhandled": false')" = 1 ]
result "JS crash" "1 Error (handled), no Java copy" $?

: > "$EVENTS"; launch && { send logged; sleep 20; }
[ "$(runs logged)" -ge 1 ] && receiver_up && [ "$(total)" = 0 ]; result "Logged error" "none" $?

: > "$EVENTS"; launch && { send rejection; sleep 20; }
[ "$(runs rejection)" -ge 1 ] && receiver_up && [ "$(total)" = 0 ] && "$ADB" shell pidof $PKG >/dev/null
result "Unhandled rejection" "none, app still open" $?

"$ADB" shell am force-stop $PKG
[ "$FAILED" = 0 ] && echo "All cases passed." || echo "Some cases failed."
exit $FAILED
