#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Flash LuneOS onto a Pixel 6a (bluejay) over fastboot: vbmeta, boot, userdata.
#
#   ./flash.sh <boot.img> <userdata.simg|userdata.img> <vbmeta.img>
#
# vbmeta: the stock bp4a vbmeta from the factory image works, or an empty one made with
#   avbtool make_vbmeta_image --flags 3 --padding_size 4096 --output vbmeta-disabled.img
#
# Needs the bootloader unlocked first (this wipes the phone):  fastboot flashing unlock
# Does NOT touch vendor_boot, dtbo, super or the bootloader/radio: the stock Android 16 vendor must stay.
# Flashing userdata replaces everything on it. Never run `fastboot -w` here.
set -e
BOOT=${1:?usage: $0 <boot.img> <userdata.simg|img> <vbmeta.img>}
USERDATA=${2:?usage: $0 <boot.img> <userdata.simg|img> <vbmeta.img>}
VBMETA=${3:?usage: $0 <boot.img> <userdata.simg|img> <vbmeta.img>}

[ -f "$BOOT" ] && [ -f "$USERDATA" ] && [ -f "$VBMETA" ] || { echo "missing image" >&2; exit 1; }
fastboot getvar product 2>&1 | grep -q bluejay || { echo "not a bluejay in fastboot" >&2; exit 1; }

fastboot --disable-verity --disable-verification flash vbmeta "$VBMETA"
fastboot flash boot "$BOOT"
fastboot flash userdata "$USERDATA"
fastboot reboot
