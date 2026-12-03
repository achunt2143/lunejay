# 04 Bluetooth through bluebinder on the Android 16 AIDL HAL

**Problem.** On Herrie's prebuilt 20261115 image `bluebinder.service` hangs in start-pre ("Waiting for bluetooth service")
and `systemctl is-system-running` stays "starting"; no adapter.

**Cause.** The stock `bluebinder_wait.sh` waits for `init.svc.*bluetooth` but the vendor service is `bcmbtlinux`, and
`bluebinder_post.sh` aborts when there is no board Bluetooth address.

**Fix.** Two seds in `bluebinder.bb` (wait script: `grep -E "init\.svc\..*(bluetooth|bcmbt)"`; post script: use the
controller's own address and exit 0) plus the bluejay Bluetooth fixup unit (hci_vhci, connman vs the HAL's rfkill, rfkill
reset). meta-webos-ports commits `78cc2839b` (this patch), `fc5b57bd3` (systemd-rfkill saved state).

**State.** Already in our recipes; **only Herrie's prebuilt image lacked it**, so on that image the two scripts were edited in
place (`/usr/sbin/bluebinder_wait.sh`, `bluebinder_post.sh`, originals in `/var/lib/luneos-fixup-backup/`). `hci_vhci.ko`
(built against our old kernel) loads on his kernel.

**Test.** `luneos-hwtest run bluetooth` (hci0 UP RUNNING, scan finds devices).

**Upstream check (to do).** Does wrynose bluebinder carry the bcmbt match and the address fallback?
