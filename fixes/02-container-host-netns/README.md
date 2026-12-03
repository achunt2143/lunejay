# 02 The Android container needs the host network namespace (Samsung LSI / Tensor modem)

**Problem.** No modem in ofono; `ofono-binder-wait.sh: giving up after 30s; still missing: slot1` (a 30 s boot delay);
`rild_exynos` logging `RIL RESET by RilApplication Init Fail` every two seconds; the Goodix fingerprint HAL logging
`[threadLoop] sendmsg failed. err=Connection refused` (its netlink socket, protocol 25, exists only in `init_net`).
Boot to multi-user took 77-130 s.

**Cause.** LXC 4.0 clones a new network namespace even with `lxc.net.0.type = none` unless `net` is in
`lxc.namespace.keep`. `rild_exynos` reads the interface index of `rmnet0` in `RilApplication::InitInstance`; in an empty
namespace there is none. Herrie's `mount-android.sh` already adds `net` for Qualcomm vendors (netmgrd, or QRTR plus
rmt_storage) and MediaTek vendors (`mtk*rild`, `ccmni0`); **Samsung LSI / Google Tensor (`rild_exynos`, `cbd`) was missing**.

**Fix.** Add the case. After the MediaTek loop in the "QMI over QRTR needs the host's network namespace" block:
`rild_exynos` or `cbd` in the vendor -> `keep_net=1`. Result on the Pixel 6a: ofono `/ril_0` powered (SIM absent, so Online
false), `all slots registered: slot1 slot2`, Goodix netlink error gone, **boot to multi-user 77 -> 30 s**, Wi-Fi and
Bluetooth unaffected.

**Where it lives.** `meta-smartphone/meta-android/recipes-core/android-system/android-system/mount-android.sh`. **Our local
meta-smartphone checkout is older than Herrie's image and has no keep_net block at all (945 lines, no `keep_net`)**, so
this patch is against the script as shipped in the 20261115 image (installed as `/usr/bin/mount-android.sh`, patch paths
`a/usr/bin/mount-android.sh`). To use it: fetch his current meta-smartphone (`git fetch origin`), rebase
`bluejay/integration-2026-10-28` onto it, then `patch -p1` with the path rewritten to the layer path above.

**Live (on the phone now).**
1. `/var/lib/lxc/android/config`: `lxc.namespace.keep = ipc user net` (original in `/var/lib/luneos-fixup-backup/android-lxc-config.orig`);
2. `/usr/bin/mount-android.sh` patched (original in the same backup dir), so a regenerated config keeps `net`.
Reboot to apply (restarting only android-system restarts the compositor and every HAL client).

**Test.** `luneos-hwtest run cellular,sys.boot_time,biometrics` (cell.slots, cell.ofono and cell.modem failed before);
`grep -c "sendmsg failed" <(lxc-attach -n android -- logcat -d)` is 0.

**Not covered.** Whether `net` sharing lets Android's netd disturb the host: Wi-Fi, DNS and Bluetooth were checked
(`luneos-hwtest run wifi,bluetooth`), mobile data needs a SIM and is untested.

**Upstream check (to do).** Does Herrie's wrynose branch already carry a Samsung LSI case? The `LUNEOS_LXC_KEEP_NET=1`
override exists as an escape hatch.
