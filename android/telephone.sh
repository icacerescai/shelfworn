#!/usr/bin/env bash
# A telephone for the checks, on a machine of GitHub's. It takes minutes to start: `start` leaves it at it while the app is
# built, and `ready` waits for it. What it says is in shots/emulator.txt.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_AVD_HOME="$PWD/.avd"
image='system-images;android-36;google_apis;x86_64'
case "${1:-}" in
  start)
    echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
    sudo udevadm control --reload-rules
    sudo udevadm trigger --name-match=kvm
    # For the made-up songs.
    (sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg > /dev/null) &
    songs=$!
    export JAVA_HOME="$JAVA_HOME_21_X64" PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
    (yes 2>/dev/null || true) | sdkmanager --install emulator platform-tools 'platforms;android-37.2' 'build-tools;37.0.0' "$image" > /dev/null
    mkdir -p "$ANDROID_AVD_HOME" shots
    echo no | avdmanager create avd --name telephone --package "$image" --device pixel_6
    nohup "$ANDROID_HOME/emulator/emulator" -avd telephone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -cores 3 > shots/emulator.txt 2>&1 &
    wait "$songs"
    ;;
  ready)
    adb=$ANDROID_HOME/platform-tools/adb
    until [ "$("$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
      pgrep -f 'avd telephone' > /dev/null || { cat shots/emulator.txt; exit 1; }
      sleep 2
    done
    # There is no graphics card: a picture of 360 by 800 points is drawn with fewer pixels.
    "$adb" shell 'wm size 720x1600; wm density 320; settings put global window_animation_scale 0; settings put global transition_animation_scale 0'
    # An app of Android's own that hangs would leave its window over ours.
    "$adb" shell settings put global hide_error_dialogs 1
    "$adb" shell 'dumpsys webviewupdate | grep -m1 "Current WebView package"'
    ;;
  *) echo 'start or ready' >&2; exit 1 ;;
esac
