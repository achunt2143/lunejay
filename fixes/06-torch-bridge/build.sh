#!/bin/bash
# Cross-compile halium-torch-bridge with the recipe-sysroot of bluebinder (it already DEPENDS on
# libgbinder, libglibutil and glib-2.0 for aarch64 - the same trick camera-probe/build.sh uses).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
W=$(ls -d /run/media/andrew/StuffLinux/luneos/tmp/work/halium_arm64-webos-linux/bluebinder/*/ | head -1)
SYSROOT=${W}recipe-sysroot
CC=${W}recipe-sysroot-native/usr/bin/aarch64-webos-linux/aarch64-webos-linux-gcc
[ -x "$CC" ] && [ -d "$SYSROOT" ] || { echo "no bluebinder sysroot: build bluebinder once ($W)" >&2; exit 1; }
export PKG_CONFIG_SYSROOT_DIR="$SYSROOT"
export PKG_CONFIG_PATH="$SYSROOT/usr/lib/pkgconfig:$SYSROOT/usr/share/pkgconfig"
export PKG_CONFIG_LIBDIR="$SYSROOT/usr/lib/pkgconfig"
"$CC" -mbranch-protection=standard --sysroot="$SYSROOT" -O2 -Wall -Wextra -Wno-unused-parameter \
    "$HERE/halium-torch-bridge.c" $(pkg-config --cflags --libs libgbinder glib-2.0 libglibutil) \
    -o "$HERE/halium-torch-bridge"
file "$HERE/halium-torch-bridge" | cut -c1-120
