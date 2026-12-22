# bluejay (Pixel 6a): what it took to boot

For someone porting on a different Android base. Updated 2026-12-03.

Our base is a **Halium 16 vendor** (`ro.vendor.build.version.release=16`, sdk 36) with the **6.1.172 android14 GKI kernel**.
Nothing here was tested on an Android 12 base. "Agnostic" means *the cause is Tensor hardware, the GKI kernel, the LXC container
model or Halium plumbing rather than the Android release*. Items marked **A16-only** can be skipped on an older vendor.

Where each fix lives (repo, branch, commit) is in [REPOS-AND-BRANCHES.md](REPOS-AND-BRANCHES.md). How to build and flash is in
[BUILD-GUIDE.md](BUILD-GUIDE.md). Hashes below are commits in those repos.

## A. Things that stop the phone booting at all

| # | Symptom | Cause | Fix | Commit | Agnostic? |
|---|---|---|---|---|---|
| 1 | Boots to nothing; halium-boot cannot find `rootfs.img` | The boot image was packed with **no kernel cmdline**, so no `datapart=` | Pack with `--cmdline "... datapart=/dev/sda27 ..."`. The Pixel bootloader *does* pass the boot.img cmdline through. **Caveat:** this was needed with our original initramfs. Herrie's newer initramfs builds `/dev/userdata` by partition name and may not need it (his kit ships an empty cmdline). We always pack with it and have not tested without | bootimg `e0e6e65` | Yes |
| 2 | Flashed fine but userdata is empty, or the rootfs is read-only | Herrie's `install.sh` needs adb in the initramfs, and there is **no working USB gadget** there. Without a `.writable_image` marker at the userdata root, halium-boot mounts the rootfs read-only | Flash a **pre-populated userdata** over fastboot; `build/make-userdata.sh` does it, marker included. Never `fastboot -w` | `build/make-userdata.sh` | Yes |
| 3 | AoC audio DSP never boots, `vendor.keymint-trusty` SIGABRT loop, Trusty log `validate_descr: unexpected status 1` | `gsa.ko` needs `trusty-ipc`. The initramfs has no dependency resolution, so `trusty-virtio` loads before its driver exists | Pre-load `trusty-core.ko` and `trusty-ipc.ko` ahead of `trusty-virtio.ko`. Herrie's newer initramfs resolves the whole `modules.dep` order instead, which also works. **Do not** resolve per module with `sed`/`grep` in a shell loop: thousands of forks hung the boot | bootimg `d82bb45` (`overlay/init-gki-modules.diff`) | Yes (Tensor GS101 plus this module set) |
| 4 | With #3 fixed: reboot loop every ~40 s, pstore shows `trusty crashed` (`block_cache_entry_data_is_dirty`) | Vendor `init.gs101.rc` does `restart storageproxyd` in `post-fs-data`. In the container keymint and the fingerprint HAL are already using it, so it is killed mid-transaction and Trusty asserts. **Corrected 2026-12-22:** this row used to blame stale files and say to move them aside. **Never move, empty or replace `/mnt/vendor/persist/ss/0`:** it holds the fingerprint calibration, its root is in RPMB, and it is never recreated. Doing so cost us the fingerprint reader ([how we got it back](../fingerprint-recovery/README.md)) | Pre-start hook that turns the `restart` into `start` (bind-mounted copy of the rc). Moving only `/data/vendor/ss/0` aside once is harmless | meta-webos-ports `6e830955e` (recipe `bluejay-trusty-storage-fixup`, hook `56-bluejay-trusty-storage`; booted on a Pixel 6a on 2026-12-22, no crash). It replaces the behaviour of `f308b6293` and `41cdcbd31` | Yes: any Tensor phone whose vendor rc restarts `storageproxyd` in a container. Back up persist first |
| 5 | No display, reboot every ~32 s, panic in `gpu_dvfs_kctx_init+0x50 [mali_kbase]` | Stock Pixel `mali_kbase` resolves the caller's tgid, recorded in the **host** PID namespace; inside the LXC container `get_pid_task()` returns NULL | `mali-kbase-fixup`: a one-instruction patch (`ldr w0,[x9]` to `mov w0,#1`, found by byte signature `162140f9200140b9` to `162140f920008052`), bind-mounted over `/vendor_dlkm/lib/modules/mali_kbase.ko`, **and** the LXC entry `/vendor_dlkm` must be `bind rbind` (plain `bind` does not carry the sub-mount). Details: [boot-fixes/mali-kbase-container-pid.md](../boot-fixes/mali-kbase-container-pid.md) | meta-smartphone `8a26e166`, `193eba84` | **Mechanism yes, bytes no.** A different vendor ships a different Mali kbase build, so the signature will not match and the instruction must be re-derived. Check pstore for the same stack first |
| 6 | Yocto-built initramfs panics ~13 s in: `exynos4_timer_resources: unable to determine tick clock rate` | `/system/bin/modprobe` (the pkvm shim) equals the GKI `CONFIG_MODPROBE_PATH`, so the kernel forks it for every `request_module()`, ~600 forks each. Probes outlast the deferred-probe timeout | An early `grep -qF` against `modules.dep`; exit 1 if the name cannot be a module | meta-smartphone `a40ea6aa` | Yes, if you use Herrie's pkvm-modprobe shim. Herrie's 20261115 kit still ships the unguarded shim |
| 7 | Random ~40 s reboot from Wi-Fi | `bcmdhd4389` (prebuilt) panics on the `p2p-dev-wlan0` P2P_DEVICE wdev, which has no `net_device` | `p2p_disabled=1`, pre-create `wlan0`, blacklist `aware_nmi0` in ConnMan. Details: [boot-fixes/wifi-p2p-panic.md](../boot-fixes/wifi-p2p-panic.md) | Only the `aware_nmi0` blacklist is carried (meta-webos-ports `da8aa92f5`). The P2P-disable half was **deliberately not carried**: it would disable Wi-Fi Direct for every arm64 Halium device. Not re-verified on wrynose | Probably (same driver family); unverified on Android 12 |
| 8 | GKI refuses vendor Wi-Fi/BT modules (protected symbols) | `MODULE_SIG_PROTECT` | `overlay/0001-gki-protected-symbols.patch`, applied with `git am` by `build-bootimg.sh`. Herrie's kernel instead has `# CONFIG_MODULE_SIG_PROTECT is not set`, the only config difference between the two kernels | bootimg `3e4bf29` | Yes. Deliberately local: it defeats a GKI check |

## B. Boots, but no UI or broken right after

| # | Symptom | Cause and fix | Commit | Agnostic? |
|---|---|---|---|---|
| 9 | Healthy boot, **no UI**; `surface-manager` hangs 90 s, forever | Android kernels have no SysV IPC. PmLogLib takes its lock, `shmget` fails, and it returns without unlocking, so every logging service waits on `/dev/shm/pmloglib.lock`. Release the lock on both error paths. Herrie's fork already contains an equivalent fix, so a current wrynose image has it | `achunt2143/meta-webos-ports#3` | Yes, Halium-wide |
| 10 | Display will not sleep | The nyx LED module must write `bl_power` as well as brightness | meta-webos-ports `20ffc7796`, `c79a08010` | Yes (panel driver behaviour) |
| 11 | Saved Wi-Fi never reconnects after a reboot | bcmdhd registers `wlan0` with a random placeholder MAC and sets the real one at first open, so ConnMan's service id changes. Open `wlan0` before ConnMan | meta-webos-ports `64e4c5c8e` (`wlan-early-up`) | Yes (same driver) |
| 12 | Bluetooth never starts; `is-system-running` stuck at `starting` | `hci_vhci.ko` is not shipped (`CONFIG_BT_HCIVHCI=m`, bootimg `e0e6e65`). **ConnMan holds `[Bluetooth] Enable=false` and cuts the HAL's own rfkill power.** systemd-rfkill re-applies the saved block on every boot after the first | meta-webos-ports `78cc2839b`, `fc5b57bd3` | **Split.** vhci module and the ConnMan/rfkill fights: yes. `bluebinder` AIDL SRCREV and the `bcmbtlinux` wait script: **A16-only** (Android 12 uses the HIDL HAL) |
| 13 | AIDL services never resolve | libgbinder preset: Android 16 needs API 36 (`aidl6` ServiceManager); set `ApiLevel = 36` in a bluejay `gbinder.d` file | meta-webos-ports `7797b2ddc` | **A16-only.** An older vendor should be fine at the generic level |
| 14 | Cellular modem absent, Goodix netlink errors, boot 77 s instead of 30 s | Samsung LSI / Tensor `rild_exynos` and `cbd` need the **host network namespace** (`lxc.namespace.keep = ipc user net`). Herrie's own rule keys on `libsec-ril.so`, which bluejay's vendor does not ship | meta-smartphone `425b10c2` | Yes (Samsung LSI modem, not the Android version) |
| 15 | Waydroid container will not start | The kernel lacks `CONFIG_NETFILTER_XT_TARGET_CHECKSUM`; `set -e` in `waydroid-net.sh` | meta-webos-ports `3807a1ded` | Yes |
| 16 | Camera app fails | Missing `ro.product.product.*` props (`deviceinfo_android_props`) | fixes/13-camera | Probably |

The hardware fixes after boot (haptics, torch, GNSS, barometer, camera, rootfs grow) are in [../fixes/](../fixes/README.md).

## C. Not tweaks, but they cost days

* **The only post-mortem channel is pstore/ramoops** (no serial, no gadget in the initramfs). It is never mounted for you: after the next
  successful boot run `mount -t pstore pstore /sys/fs/pstore` and read `console-ramoops-0` (the previous boot's console, panic included).
  Pack boot images with `printk.devkmsg=on keep_bootcon`. The initramfs also mirrors `/dev/trusty-log0` to kmsg (bootimg `dbae765`): that is
  what exposed #4. The file is a ring buffer, so the panic is near the end, not at EOF.
* **`fastboot set_active <slot>` between test cycles.** Repeated failed boots burn `slot-retry-count` and can mark the slot unbootable.
* **Always check the second boot**, not just the first. The Bluetooth/rfkill bug and the Wi-Fi MAC bug only showed after a reboot.
* **Compare PID numbers and step timings against a known-good boot.** A huge PID gap before the first `insmod` is a fork storm (#6).
* Flash vbmeta with `--disable-verity --disable-verification`.
* The phone's rootfs is the generic **`halium-arm64`** image. `MACHINE=bluejay` builds only the initramfs and boot image, so a
  `:bluejay`-scoped rootfs override is silently skipped. Gate per-device behaviour at runtime (`/proc/device-tree/compatible` is
  `google,GS101 BLUEJAY`) or in a `luneos-device-config` adaptation.

## D. If you are porting on an Android 12 base

1. #1, #2, #4 and the notes in C apply regardless of base.
2. #3 and #8 apply if you run the same GKI-style kernel and vendor modules. With an older kernel and its own vendor modules the module
   names and dependency chain differ. The *failure signature* (Trusty log `validate_descr`, AoC `Offline`) is what to look for.
3. #5 is the one most likely to bite, and its fix does not transfer as bytes. Same crash, new patch: [boot-fixes/mali-kbase-container-pid.md](../boot-fixes/mali-kbase-container-pid.md)
   explains how to find the instruction.
4. Skip #13 and the AIDL halves of #12 and of biomd.

## Gaps in this record

* Not re-checked: whether Herrie has taken any of #1 to #8 into his repos since 2026-11-18.
* Cellular with a SIM is open and is not a boot issue. Fingerprint works since 2026-12-22 ([how](../fingerprint-recovery/README.md)).
