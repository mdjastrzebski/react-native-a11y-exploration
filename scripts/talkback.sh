#!/bin/sh
# Drive real TalkBack on the Android emulator.
#
# `adb shell input` and agent-device gestures are injected after Android's accessibility
# input filter, so TalkBack never sees them as gestures. They activate elements directly.
# This script sends touches through the emulator console instead (virtual hardware), which
# TalkBack does interpret. Emulator only, and it needs ~/.emulator_console_auth_token.
#
# Usage:
#   scripts/talkback.sh on | off      enable / disable TalkBack
#   scripts/talkback.sh next | prev   swipe right / left (move accessibility focus)
#   scripts/talkback.sh activate      double tap (activate the focused element)
# Optional: ANDROID_SERIAL selects the emulator.
set -e

SERVICE=com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService

size() { adb shell wm size | tail -1 | sed 's/.*: //'; }
W=$(size | cut -dx -f1); H=$(size | cut -dx -f2)
ax() { echo $(( $1 * 32767 / W )); }
ay() { echo $(( $1 * 32767 / H )); }
ev() { adb emu event send "$@" EV_SYN:0:0 > /dev/null; }

down() { ev EV_ABS:ABS_MT_SLOT:0 EV_ABS:ABS_MT_TRACKING_ID:1 EV_ABS:ABS_MT_POSITION_X:"$(ax "$1")" EV_ABS:ABS_MT_POSITION_Y:"$(ay "$2")" EV_ABS:ABS_MT_PRESSURE:50 EV_KEY:BTN_TOUCH:1; }
move() { ev EV_ABS:ABS_MT_POSITION_X:"$(ax "$1")" EV_ABS:ABS_MT_POSITION_Y:"$(ay "$2")"; }
up() { ev EV_ABS:ABS_MT_TRACKING_ID:-1 EV_KEY:BTN_TOUCH:0; }

swipe() { # x0 x1 y
  down "$1" "$3"
  for i in 1 2 3 4 5 6; do move $(( $1 + ($2 - $1) * i / 6 )) "$3"; done
  up
}

Y=$(( H * 9 / 10 ))
case "$1" in
  on) adb shell settings put secure enabled_accessibility_services "$SERVICE" ;;
  off) adb shell settings put secure enabled_accessibility_services '""' ;;
  next) swipe $(( W / 7 )) $(( W * 5 / 6 )) "$Y" ;;
  prev) swipe $(( W * 5 / 6 )) $(( W / 7 )) "$Y" ;;
  activate) X=$(( W / 2 )); down "$X" "$Y"; up; down "$X" "$Y"; up ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac
