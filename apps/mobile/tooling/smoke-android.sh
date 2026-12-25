#!/usr/bin/env bash
# Installs an APK on the running emulator and checks that Chef reaches its first screen.
set -euo pipefail

apk="$1"
id=dev.chef.mobile

adb install -r "$apk"
adb logcat -c
adb shell am start -W -n "$id/.MainActivity"

screen=""
for _ in $(seq 1 30); do
  adb shell uiautomator dump /sdcard/screen.xml > /dev/null 2>&1 || true
  screen="$(adb shell cat /sdcard/screen.xml 2> /dev/null || true)"
  if [[ "$screen" == *"Scan QR code"* ]]; then
    # The web views start a moment later: give a crash in one of them time to show.
    sleep 5
    if [[ -n "$(adb shell pidof "$id")" ]] && ! adb logcat -d -b crash | grep -q "$id"; then
      echo "Chef started"
      exit 0
    fi
    break
  fi
  sleep 3
done

echo "::error::Chef didn't reach its first screen"
grep -oE 'text="[^"]+"' <<< "$screen" || true
adb logcat -d -b crash
adb logcat -d -s ReactNativeJS:V AndroidRuntime:E | tail -50
exit 1
