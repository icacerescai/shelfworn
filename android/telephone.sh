#!/usr/bin/env bash
# A telephone for the checks, on a machine of GitHub's. It takes minutes to be there: `start` leaves it at it while the app is
# built, and `ready` waits for it. What it says is in shots/. After a check that failed on it, `again` turns on a new one if this
# one has ended by itself, and says no if it is still there; `why` says how the machine was.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_AVD_HOME="$PWD/.avd"
# ANDROID: another version of it, by its number.
image="system-images;android-${ANDROID:-36};google_apis;x86_64"
adb=$ANDROID_HOME/platform-tools/adb
get() { (yes 2>/dev/null || true) | JAVA_HOME="$JAVA_HOME_21_X64" "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --install "$@" > /dev/null; }
# Now and then Ubuntu's servers take the question and never answer: what came once is kept in ~/.ffmpeg, and if it is not there
# they are asked again.
ffmpeg() {
  mkdir -p ~/.ffmpeg
  if ls ~/.ffmpeg/*.deb > /dev/null 2>&1 && sudo dpkg -i ~/.ffmpeg/*.deb > /dev/null; then return; fi
  for _ in 1 2 3; do
    if sudo timeout 80 sh -c "dpkg --configure -a; apt-get update -qq && apt-get install -y -qq -f --download-only -o Dir::Cache::archives=$HOME/.ffmpeg ffmpeg && apt-get install -y -qq -f -o Dir::Cache::archives=$HOME/.ffmpeg ffmpeg" > /dev/null; then
      sudo rm -rf ~/.ffmpeg/partial ~/.ffmpeg/lock
      sudo chown -R "$USER" ~/.ffmpeg
      echo "ffmpeg came, in $(ls ~/.ffmpeg | wc -l) packages"
      return
    fi
    echo 'ffmpeg did not come, once more'
  done
  return 1
}
# An app of Android's own that hangs puts a window over ours, and takes its touches: there are to be none. So does the note that
# Android shows the first time an app takes the whole screen, as ours does when it is new: it has been seen. There is no graphics
# card either: a picture of 360 by 800 points is drawn with fewer pixels.
set_up() {
  "$adb" shell 'settings put global hide_error_dialogs 1; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put secure immersive_mode_confirmations confirmed; [ "$(settings get global hide_error_dialogs)" = 1 ] && wm size 720x1600 && wm density 320'
}
# Out of the hands of who asks for it: a child that ended would still be counted as there until its parent asks after it.
turn_on() { (nohup bash "$0" turn-on > shots/emulator.txt 2>&1 & echo $! > shots/emulator.pid); }
case "${1:-}" in
  start)
    mkdir -p "$ANDROID_AVD_HOME" shots
    echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
    sudo udevadm control --reload-rules
    sudo udevadm trigger --name-match=kvm
    # For the made-up songs.
    ffmpeg &
    songs=$!
    # What Gradle needs comes first, and the telephone, which is a lot more, while it builds.
    get platform-tools 'platforms;android-37.2' 'build-tools;37.0.0'
    turn_on
    wait "$songs"
    ;;
  turn-on)
    get emulator "$image"
    echo no | JAVA_HOME="$JAVA_HOME_21_X64" "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd --force --name telephone --package "$image" --device pixel_6
    # As soon as it listens, which is long before it is on: it hangs most while it starts.
    (until set_up > /dev/null 2>&1; do sleep 1; done; echo "it was set up after $SECONDS s") &
    exec "$ANDROID_HOME/emulator/emulator" -avd telephone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -cores 3
    ;;
  ready)
    until [ "$("$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
      kill -0 "$(cat shots/emulator.pid)" 2>/dev/null || { cat shots/emulator.txt; exit 1; }
      sleep 2
    done
    echo "it is on after $SECONDS s"
    set_up
    "$adb" shell 'dumpsys webviewupdate | grep -m1 "Current WebView package"'
    # One that has just been turned on is busy with itself, and slow to hear a finger or to read a song: nobody's telephone is
    # like that when they open the app. It is ready when it rests for ten seconds, or after two minutes all the same.
    calm=0
    for _ in $(seq 24); do
      rest=$("$adb" shell 'head -1 /proc/stat; sleep 5; head -1 /proc/stat' | awk '{ all = 0; for (i = 2; i <= 9; i++) all += $i; if (NR == 1) { a = all; r = $5 + $6 } else printf "%d", ($5 + $6 - r) * 100 / (all - a) }')
      if [ "$rest" -ge 75 ]; then calm=$((calm + 1)); else calm=0; fi
      echo "resting $rest% of the time, $SECONDS s"
      [ "$calm" -lt 2 ] || break
    done
    # One that was there before the setting stays until it is answered.
    for _ in 1 2 3; do
      [ "$("$adb" shell dumpsys window windows | grep -c 'Application Not Responding' || true)" != 0 ] || break
      echo 'an app of Android did not answer: it is told to wait'
      at=$("$adb" shell 'uiautomator dump /sdcard/ui.xml > /dev/null; cat /sdcard/ui.xml' | grep -oE 'text="Wait"[^>]*bounds="\[[0-9]+,[0-9]+' | grep -oE '[0-9]+,[0-9]+$' || true)
      [ -z "$at" ] || "$adb" shell input tap $((${at%,*} + 10)) $((${at#*,} + 10))
      sleep 2
    done
    ;;
  again)
    # An app cannot end the machine it runs in: when that is gone, nothing was found out about the app. A failure with the
    # telephone still there is the app's, and stays one.
    if kill -0 "$(cat shots/emulator.pid)" 2>/dev/null; then exit 1; fi
    bash "$0" why
    mv shots/emulator.txt shots/emulator-ended.txt
    mv shots/why.txt shots/why-ended.txt
    echo '::warning::the emulator ended by itself, and the check is done once more on a new one'
    turn_on
    exec bash "$0" ready
    ;;
  why)
    # One that stops answering adb leaves no log of its own: whether it still runs, and what the machine under it had and did.
    set +e +o pipefail
    {
      timeout 30 "$adb" devices -l
      if pgrep -f qemu-system > /dev/null; then echo 'the emulator is still running'; pgrep -af qemu-system | cut -c1-200
      else echo 'the emulator has ended'; fi
      # What it wrote down of its own crashes, by name and size only.
      find /tmp/android-"$(id -un)" -path '*emu-crash*' -type f -printf '%s bytes, %TT, %p\n' | tail -10
      free -m
      df -h .
      ps -eo pid,stat,rss,pcpu,etime,comm --sort=-rss | head -8
      sudo dmesg -T | grep -iE 'out of memory|oom|killed process|segfault|kvm' | tail -20
      tail -30 shots/emulator.txt
    } 2>&1 | tee shots/why.txt
    ;;
  *) echo 'start, ready, again or why' >&2; exit 1 ;;
esac
