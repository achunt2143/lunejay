#!/system/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Boot ONE time with a test copy of the vault, then go back by itself.
# Install as /data/adb/post-fs-data.d/00-vault-test.sh (Magisk). Use with service-restore.sh.
#   armed  -> put the test file in for this boot
#   trying -> the last boot never finished: put the original back before anything reads it
# /data/adb/vault-test must hold: orig, probe (the test file), orig.sha, probe.sha, and state containing "armed".
R=/data/adb/vault-test; F=/mnt/vendor/persist/ss/0
[ -f $R/state ] || exit 0
h(){ sha256sum "$1" | cut -d' ' -f1; }
put(){ dd if="$1" of="$F" bs=65536 conv=notrunc,fsync 2>/dev/null; }   # in place: keeps owner, mode and label
log(){ echo "$(cut -d' ' -f1 /proc/uptime) $*" >> $R/guard.log; }
O=$(cat $R/orig.sha); P=$(cat $R/probe.sha)
case "$(cat $R/state)" in
 armed)
  [ "$(h $F)" = "$O" ] && [ "$(h $R/orig)" = "$O" ] && [ "$(h $R/probe)" = "$P" ] || { echo aborted > $R/state; log "abort: a hash is wrong, nothing changed"; exit 0; }
  echo trying > $R/state; sync
  put $R/probe
  if [ "$(h $F)" = "$P" ]; then log "test file in place"; else put $R/orig; echo aborted > $R/state; log "swap failed, original restored: $(h $F)"; fi; sync ;;
 trying)
  cat $F > $R/after-crash; put $R/orig; sync     # keep what the crashed boot left: it may be the only right copy
  [ "$(h $F)" = "$O" ] && echo reverted > $R/state; log "previous boot did not finish; now $(h $F)"; sync ;;
esac
exit 0
