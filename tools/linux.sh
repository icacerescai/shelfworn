#!/bin/bash
# Puts Shelfworn on a Linux where it never was and does with it what a person would, for GitHub: not for anybody's own PC.
#
#   bash tools/linux.sh deb | AppImage [--unsandboxed]
#
# As root in a container or as somebody with sudo. The files are taken from dist/. What a desktop already has, and the
# program needs, is only what the .deb asks for; the rest of what is installed here is for the check itself.
set -euo pipefail
what=$1; shift
root=(); [ "$(id -u)" = 0 ] || root=(sudo)
export DEBIAN_FRONTEND=noninteractive
"${root[@]}" apt-get update -qq
"${root[@]}" apt-get install -y -qq --no-install-recommends xvfb xauth dbus dbus-x11 pulseaudio pulseaudio-utils playerctl x11-utils desktop-file-utils procps > /dev/null

# The package itself also brings the libraries an AppImage finds in any desktop.
"${root[@]}" apt-get install -y -qq --no-install-recommends ./dist/Shelfworn-Linux.deb > /dev/null
desktop-file-validate /usr/share/applications/shelfworn.desktop
cat /usr/share/applications/shelfworn.desktop
if ldd /opt/Shelfworn/shelfworn | grep 'not found'; then echo 'the .deb does not ask for all it needs'; exit 1; fi
echo 'ok  the .deb installs, with all it needs'
program=/usr/bin/shelfworn
if [ "$what" = AppImage ]; then
  "${root[@]}" apt-get purge -y -qq shelfworn > /dev/null
  "${root[@]}" apt-get install -y -qq --no-install-recommends fuse3 > /dev/null
  if ldconfig -p | grep -q 'libfuse\.so\.2'; then echo '    libfuse2 is here'; else echo '    libfuse2 is not here'; fi
  chmod +x dist/Shelfworn-Linux.AppImage
  program=$PWD/dist/Shelfworn-Linux.AppImage
fi

person=()
if [ "$(id -u)" = 0 ]; then
  useradd -m person
  mkdir -p shots; chown person shots
  person=(runuser -u person --)
fi
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d); chmod 700 "$XDG_RUNTIME_DIR"
[ ${#person[@]} = 0 ] || chown person "$XDG_RUNTIME_DIR"
export PROGRAM=$program
"${person[@]}" xvfb-run -a -s '-screen 0 1366x768x24' dbus-run-session -- bash -c '
  set -e
  pulseaudio --daemonize=yes --exit-idle-time=-1 -n -L "module-native-protocol-unix" -L "module-null-sink sink_name=heard"
  pactl set-default-sink heard
  node tools/linux.mjs "$PROGRAM" "$@"
' check "$@"

if [ "$what" = deb ]; then
  "${root[@]}" apt-get purge -y -qq shelfworn > /dev/null
  if [ -e /opt/Shelfworn ] || [ -e /usr/bin/shelfworn ] || [ -e /usr/share/applications/shelfworn.desktop ]; then echo 'something of it is left'; exit 1; fi
  echo 'ok  it goes, and leaves nothing in the system'
fi
