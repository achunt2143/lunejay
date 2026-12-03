#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Install the factory fingerprint (UDFPS) calibration that Google hosts for a Pixel, from a host with fastboot.
# This is what https://pixelrepair.withgoogle.com/udfps does over WebUSB, step for step:
#   fastboot oem udfps get-cal-url      -> the URL of this phone's signed calibration
#   download it                          -> storage.googleapis.com/hardware-mfg-data-ext-sacal/<id>.signed.cal
#   fastboot stage <file>; fastboot oem udfps update-cal   -> the bootloader checks the signature against the
#                                          display serial and writes the blob to the mfg_data partition
# Usage: udfps-calibrate.sh [--dry-run]    --dry-run stops after the download and its checks.
# The phone must be in the bootloader (`adb shell 'sync; reboot bootloader'` on LuneOS, power+volume-down otherwise).
# Back up first: adb exec-out "dd if=/dev/sdd bs=1M 2>/dev/null" | gzip > mfg_data-lun-sdd.gz  (devinfo is on that LUN).
set -eu
dry=0; [ "${1:-}" = "--dry-run" ] && dry=1
fb() { fastboot "$@" 2>&1; }

fastboot devices | grep -q fastboot || { echo "no device in fastboot"; exit 1; }
url=$(fb oem udfps get-cal-url | sed -n 's/^(bootloader) *\(https:[^ ]*\)$/\1/p' | sed -n 1p)
[ -n "$url" ] || { echo "the bootloader gave no calibration url (this model is not supported by udfps?)"; exit 1; }
echo "calibration: $url"

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
curl -fsS -o "$dir/cal.signed.cal" "$url"
size=$(wc -c < "$dir/cal.signed.cal")
magic=$(head -c 4 "$dir/cal.signed.cal" | od -An -tx1 | tr -d ' \n')
echo "downloaded $size bytes, magic $magic"
[ "$size" -gt 100000 ] && [ "$magic" = "11ca11ca" ] || { echo "that does not look like a calibration file"; exit 1; }
[ $dry = 1 ] && { echo "dry run: nothing written to the phone"; exit 0; }

fb stage "$dir/cal.signed.cal" | tail -n 2
out=$(fb oem udfps update-cal)
echo "$out"
echo "$out" | grep -q "signature validation:passed" || { echo "the bootloader refused the file"; exit 1; }
echo "installed. Reboot: fastboot reboot; then luneos-hwtest run fp.mfg_data"
