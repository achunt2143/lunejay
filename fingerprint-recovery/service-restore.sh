#!/system/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Second half: install as /data/adb/service.d/00-vault-test.sh (Magisk).
# Records the boot log for a minute, then puts the original back, unless Trusty changed the file.
R=/data/adb/vault-test; F=/mnt/vendor/persist/ss/0
[ "$(cat $R/state 2>/dev/null)" = trying ] || exit 0
h(){ sha256sum "$1" | cut -d' ' -f1; }
(
 logcat -b all -f $R/boot.log & L=$!
 sleep 60; kill $L
 echo "calibration state: $(getprop vendor.gf.cali.state)  init error: $(getprop vendor.fingerprint.init.error)" >> $R/guard.log
 cat $F > $R/after
 if [ "$(h $R/after)" = "$(cat $R/probe.sha)" ]; then
   dd if=$R/orig of=$F bs=65536 conv=notrunc,fsync 2>/dev/null; sync
   [ "$(h $F)" = "$(cat $R/orig.sha)" ] && echo done > $R/state; echo "unmodified by Trusty; restored" >> $R/guard.log
 else
   # Trusty wrote to it, so its secure record moved too. Do NOT put the old file back: copy this one off first.
   echo modified > $R/state; echo "Trusty MODIFIED the file: $(h $R/after); left in place" >> $R/guard.log
 fi; sync
) > /dev/null 2>&1 &
