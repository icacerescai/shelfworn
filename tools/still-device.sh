#!/usr/bin/env bash
set -euo pipefail
adb="$ANDROID_HOME/platform-tools/adb"
app=dev.shelfworn.app.debug
runner="$app.test/androidx.test.runner.AndroidJUnitRunner"
"$adb" root
"$adb" wait-for-device
"$adb" install -r android/app/build/outputs/apk/debug/app-debug.apk
"$adb" install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
"$adb" shell cmd notification allow_dnd "$app"
zen() { "$adb" shell settings get global zen_mode | tr -d '\r'; }
wait_for() {
  local want=$1 limit=$2 start=$SECONDS
  while [ "$SECONDS" -lt $((start + limit)) ]; do
    if [ "$(zen)" = "$want" ]; then echo "$((SECONDS-start)) seconds until zen=$want"; return 0; fi
    sleep 1
  done
  echo "zen did not become $want in $limit seconds"
  return 1
}
begin() {
  local mode=$1
  "$adb" logcat -c
  "$adb" shell am instrument -w -e mode "$mode" -e class dev.shelfworn.android.StillDeviceTest#holdsUntilTheSystemEndsIt "$runner" > "shots/instrument-$mode.txt" 2>&1 &
  local start=$SECONDS
  until "$adb" logcat -d -s StillDevice:I '*:S' | grep -q "READY $mode"; do
    [ "$SECONDS" -lt $((start + 90)) ] || { cat "shots/instrument-$mode.txt"; return 1; }
    sleep 1
  done
  wait_for 1 15
}
echo 'Notification while off'
"$adb" shell su shell cmd notification post -v -t StillOff still-off Test
sleep 3
"$adb" shell dumpsys notification --noredact > shots/notification-off.txt
grep -q StillOff shots/notification-off.txt
awk '/NotificationRecord\(.*tag=still-off/{found=1} found && /mIntercept=/{if ($0 ~ /mIntercept=false/) exit 0; exit 1} END {if (!found) exit 1}' shots/notification-off.txt
for mode in playing reading; do
  echo "Plain kill while $mode"
  begin "$mode"
  "$adb" shell su shell cmd notification post -v -t StillOn still-on Test
  sleep 3
  "$adb" shell dumpsys notification --noredact > "shots/notification-$mode.txt"
  grep -q StillOn "shots/notification-$mode.txt"
  awk '/NotificationRecord\(.*tag=still-on/{found=1} found && /mIntercept=/{if ($0 ~ /mIntercept=true/) exit 0; exit 1} END {if (!found) exit 1}' "shots/notification-$mode.txt"
  pid=$("$adb" shell pidof "$app" | tr -d '\r')
  "$adb" shell kill -9 "$pid"
  wait_for 0 60
done
echo 'Swipe from recents while reading'
begin reading
"$adb" shell input keyevent KEYCODE_APP_SWITCH
sleep 2
"$adb" exec-out screencap -p > shots/recents-before.png
"$adb" shell uiautomator dump /sdcard/still-recents.xml > /dev/null || true
"$adb" shell cat /sdcard/still-recents.xml > shots/recents.xml || true
"$adb" shell input swipe 360 1050 360 250 300
"$adb" exec-out screencap -p > shots/recents-after.png
"$adb" shell dumpsys activity activities > shots/recents-activities.txt
wait_for 0 60
echo 'Force-stop while reading'
begin reading
"$adb" shell am force-stop "$app"
echo "After force-stop zen=$(zen)"
"$adb" shell dumpsys notification zen > shots/force-stop-rule.txt
"$adb" shell input keyevent KEYCODE_WAKEUP
"$adb" shell am start -a android.settings.ZEN_MODE_AUTOMATION_SETTINGS > /dev/null || true
sleep 3
"$adb" shell uiautomator dump /sdcard/still-rule.xml > /dev/null || true
"$adb" shell cat /sdcard/still-rule.xml > shots/force-stop-settings.xml || true
"$adb" exec-out screencap -p > shots/force-stop-settings.png || true
"$adb" shell am start -n "$app/dev.shelfworn.android.MainActivity" > /dev/null
wait_for 0 30
