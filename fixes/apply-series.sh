#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Apply the layer patches of this ledger to meta-webos-ports, in order, with git am.
#
#   ./apply-series.sh [--check] [LAYER_DIR]
#
# --check  apply them in a throwaway clone instead and report, touching nothing.
# LAYER_DIR defaults to ~/luneos-build/webos-ports/meta-webos-ports and must be clean.
#
# Only the patches that target meta-webos-ports are listed. The others are source or device patches
# (see each README): 02 (mount-android.sh of the image), 03 and 04 (already committed locally), 05/0002
# and 09/0001 and 10/0001 (source patches, carried by the layer patches below), 08 (device data).
set -e
here=$(cd "$(dirname "$0")" && pwd)
check=0
[ "$1" = "--check" ] && { check=1; shift; }
layer=${1:-$HOME/luneos-build/webos-ports/meta-webos-ports}

series="
01-connman-adapter-modprobe/0001-*.patch
05-haptics-evdev-force-feedback/0003-*.patch
06-torch-bridge/0001-*.patch
06-torch-bridge/0002-*.patch
07-rootfs-grow/0001-*.patch
09-barometer-qtsensors-plugin/0002-*.patch
10-gnss-aidl/0002-*.patch
13-camera/0001-*.patch
"

if [ "$check" = 1 ]; then
    tmp=$(mktemp -d)
    git clone -q --shared "$layer" "$tmp/layer"
    git -C "$tmp/layer" checkout -q "$(git -C "$layer" branch --show-current)"
    layer=$tmp/layer
else
    [ -z "$(git -C "$layer" status --short)" ] || { echo "$layer is not clean" >&2; exit 1; }
fi

for p in $series; do
    for f in "$here"/$p; do
        printf '%s: ' "${f#$here/}"
        git -C "$layer" -c user.name="$(git -C "$layer" config user.name)" -c user.email="$(git -C "$layer" config user.email)" am -q "$f" && echo ok
    done
done
[ "$check" = 1 ] && { rm -rf "$tmp"; echo "series applies cleanly (checked in a throwaway clone)"; }
