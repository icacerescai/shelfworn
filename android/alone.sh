#!/system/bin/sh
# Runs on the telephone by itself, with no computer: what happens to the sound, each half second, for so many minutes.
# Nothing is played, changed or recorded with the microphone, and no name of a song is kept.
MIN=${1:-15}; OUT=${2:-/data/local/tmp/shelfworn-auto}; APP=${3:-dev.shelfworn.app}
rm -rf "$OUT"; mkdir -p "$OUT"; echo $$ > "$OUT/pid"
{ getprop ro.product.model; getprop ro.build.version.release; dumpsys package $APP | grep -m1 versionName; date; } > "$OUT/telephone.txt"
logcat -c 2>/dev/null
logcat -v threadtime -f "$OUT/logcat.txt" -r 8192 -n 4 MediaFocusControl:V WiredAccessoryManager:V WiredAccessoryObserver:V AS.AudioDeviceBroker:V AS.AudioDeviceInventory:V AS.AudioService:V AudioTrack:W AudioFlinger:W AudioSystem:W Disc:V ExoPlayerImpl:W MediaCodecAudioRenderer:V AndroidRuntime:E ActivityManager:I '*:S' &
LOG=$!
END=$(( $(date +%s) + MIN * 60 )); LAST=''; N=0
while [ "$(date +%s)" -lt "$END" ] && [ ! -e "$OUT/stop" ]; do
  # Playing or not, how loud, who has the sound, and by where it goes out. A line only when something is other than before.
  S=$(dumpsys media_session | awk -v a=$APP '/^ *[A-Za-z].* \(userId=|package=/ {on = index($0, a) > 0} on && /state=PlaybackState/ {sub(/.*state=PlaybackState *\{state=/, ""); sub(/,.*/, ""); print; exit}')
  A=$(dumpsys audio)
  F=$(echo "$A" | awk '/Audio Focus stack entries/ {on=1; next} on && /^ *source:/ {p=$0; sub(/.*pack: */, "", p); sub(/ .*/, "", p); g=$0; sub(/.*gain: */, "", g); sub(/ .*/, "", g); l=$0; sub(/.*loss: */, "", l); sub(/ .*/, "", l); printf "%s:%s:%s ", p, g, l; next} on && /^ *$/ {exit}')
  V=$(echo "$A" | awk '/^- STREAM_MUSIC:/ {on=1; next} on && /Muted:/ {m=$2} on && /streamVolume:/ {v=$0; sub(/.*streamVolume:/, "", v); sub(/ .*/, "", v)} on && /Current:/ {c=$0; sub(/.*Current: */, "", c)} on && /Devices:/ {d=$0; sub(/.*Devices: */, "", d); print "muted=" m " [" c "] by " d; exit}')
  NOW="state=$S | focus=$F| music $V"
  [ "$NOW" != "$LAST" ] && { echo "$(date '+%H:%M:%S') $NOW" >> "$OUT/line.txt"; LAST=$NOW; }
  # The tracks of the mixer, with what they lacked, each five seconds.
  [ $((N % 10)) = 0 ] && { echo "== $(date '+%H:%M:%S')"; dumpsys media.audio_flinger | grep -E "^Output thread|Standby:|Output devices?:|Sample rate:|Total writes|underrun|Underrun|^ +(F|S|N|D|P)? *[A-Z ]* +[0-9]+ +(yes|no) " | cut -c1-190; } >> "$OUT/mixer.txt"
  N=$((N + 1)); sleep 0.5
done
dumpsys audio | sed -n '/focus commands/,/^ *$/p; /wired/Ip; /Events log/,/^ *$/p' | cut -c1-240 > "$OUT/audio-end.txt"
dumpsys media.metrics --since 0 2>/dev/null | grep -E "audiotrack|audio.track" | tail -60 | cut -c1-300 > "$OUT/metrics.txt"
kill $LOG 2>/dev/null; echo "$(date '+%H:%M:%S') end, $N looks" >> "$OUT/line.txt"; rm -f "$OUT/pid"
