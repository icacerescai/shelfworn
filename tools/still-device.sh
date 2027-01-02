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
"$adb" shell su shell cmd notification post -v -t 'Still off' still-off 'A test notification'
sleep 3
"$adb" shell dumpsys notification --noredact > shots/notification-off.txt
grep -q 'Still off' shots/notification-off.txt
for mode in playing reading; do
  echo "Plain kill while $mode"
  begin "$mode"
  "$adb" shell su shell cmd notification post -v -t 'Still on' still-on 'A test notification'
  sleep 3
  "$adb" shell dumpsys notification --noredact > "shots/notification-$mode.txt"
  grep -q 'Still on' "shots/notification-$mode.txt"
  pid=$("$adb" shell pidof "$app" | tr -d '\r')
  "$adb" shell kill -9 "$pid"
  wait_for 0 60
done
echo 'Swipe from recents while reading'
begin reading
"$adb" shell input keyevent KEYCODE_APP_SWITCH
sleep 2
"$adb" shell input swipe 360 1050 360 250 300
wait_for 0 60
echo 'Force-stop while reading'
begin reading
"$adb" shell am force-stop "$app"
echo "After force-stop zen=$(zen)"
"$adb" shell dumpsys notification zen > shots/force-stop-rule.txt
"$adb" shell am start -n "$app/dev.shelfworn.android.MainActivity" > /dev/null
wait_for 0 30
