#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Build the flashable userdata for the Pixel 6a (bluejay): an ext4 image labelled "userdata"
# holding rootfs.img and android-rootfs.img side by side, plus the ".writable_image" marker.
#
#   ./make-userdata.sh <rootfs.img> <android-rootfs.img> [out-prefix]
#
# Writes <out-prefix>.img (raw ext4) and, if img2simg is installed, <out-prefix>.simg (fastboot-friendly sparse).
#
# Why each piece:
#  * The Halium initramfs looks for rootfs.img on the userdata partition and loop-mounts it as /.
#  * android-rootfs.img (the Halium GSI) sits NEXT TO it, not inside it: that is the halium file layout.
#  * ".writable_image" makes halium-boot mount the rootfs read-write. Without it you get a read-only rootfs
#    ("user mode") with /var and /home bind-mounted from userdata/luneos-data.
#  * The image is deliberately smaller than the ~110 GB partition; the initramfs grows it on first boot
#    (needs the sysfs-based resize_userdata_if_needed(), which the current initramfs-scripts-halium has: the old
#    one only matched /dev/mmcblk* and /dev/disk*, and UFS userdata resolves to /dev/sd*).
#  * Never flash this with `fastboot -w`; flashing userdata replaces everything on it.
set -e

ROOTFS=${1:?usage: $0 <rootfs.img> <android-rootfs.img> [out-prefix]}
ANDROID=${2:?usage: $0 <rootfs.img> <android-rootfs.img> [out-prefix]}
PREFIX=${3:-userdata-luneos}
SIZE=${USERDATA_SIZE:-10240m}

for f in "$ROOTFS" "$ANDROID"; do
    [ -f "$f" ] || { echo "missing $f" >&2; exit 1; }
done
command -v mke2fs >/dev/null || { echo "missing tool: mke2fs (e2fsprogs)" >&2; exit 1; }

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/userdata-stage.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT
# hardlink when on the same filesystem (free), otherwise copy; mke2fs -d reads the content either way
ln -f "$ROOTFS"  "$STAGE/rootfs.img"         2>/dev/null || cp "$ROOTFS"  "$STAGE/rootfs.img"
ln -f "$ANDROID" "$STAGE/android-rootfs.img" 2>/dev/null || cp "$ANDROID" "$STAGE/android-rootfs.img"
: > "$STAGE/.writable_image"

echo "Building $PREFIX.img ($SIZE) ..."
rm -f "$PREFIX.img"
mke2fs -q -F -t ext4 -L userdata -d "$STAGE" "$PREFIX.img" "$SIZE"
e2fsck -fn "$PREFIX.img" >/dev/null && echo "e2fsck: clean"

if command -v img2simg >/dev/null; then
    img2simg "$PREFIX.img" "$PREFIX.simg"
    ls -la "$PREFIX.img" "$PREFIX.simg"
else
    echo "img2simg not found (android-tools / android-sdk-libsparse-utils): flash the raw image or install it" >&2
    ls -la "$PREFIX.img"
fi
