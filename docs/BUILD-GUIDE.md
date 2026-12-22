# Build and flash guide: LuneOS on the Pixel 6a (bluejay)

How we go from source to a booting phone. Updated 2026-12-03. Read [BOOT-FIXES.md](BOOT-FIXES.md) first for *why* each fix exists, and
[REPOS-AND-BRANCHES.md](REPOS-AND-BRANCHES.md) for which branch to use.

Things we could not verify while writing this are marked **(unverified)**. If you hit one, fix this file.

## 0. The pieces

| Piece | Comes from | Device-specific? |
|---|---|---|
| `boot.img` (header v4: GKI kernel + initramfs + cmdline) | kernel: `luneos-bootimg-bluejay` or a prebuilt one; initramfs: Yocto `MACHINE=bluejay` | yes |
| `rootfs.img` (LuneOS, arm64) | Yocto `MACHINE=halium-arm64`, target `luneos-dev-image` | **no**: one image for every arm64 Halium phone |
| `android-rootfs.img` (Halium 16 GSI) | a Halium GSI (the `android-system-image` recipe in meta-smartphone, or the file from Herrie's kit) | no |
| `userdata.img` / `.simg` | `build/make-userdata.sh` (rootfs + android-rootfs + `.writable_image`) | no |
| `vbmeta.img` | stock bp4a `vbmeta`, or an empty one with flags 3 | no |
| everything else (vendor, vendor_boot, dtbo, super, firmware, bootloader) | **stays stock on the phone** | |

The phone's vendor partition, kernel modules and Trusty/AoC firmware are Google's. We ship no vendor blobs.

## 1. Before you start

**The phone**
* Bootloader unlocked (`fastboot flashing unlock`; this wipes the phone).
* Running stock Android 16 (bp4a) or newer on **both** slots, so the vendor and its modules match the kernel we build.
* **Anti-rollback:** never flash anything older than the May-2025 release. Nothing here touches the bootloader or radio.
* Do not touch `vendor_boot`, `dtbo` or `super`.
* You will not have serial or adb during early boot (no USB gadget in the initramfs). Plan on **pstore** for crash logs: see section 8.

**The build host** (what we use; smaller may work)
* 12 cores, 30 GB RAM, about 400 GB free disk for `TMPDIR`/sstate/downloads. A full `luneos-dev-image` took about **33 hours** of wall time,
  dominated by the Chromium (`webruntime-clang`) build. Later builds reuse sstate.
* The kernel build needs about 40 GB, 16 GB RAM, `repo`, `git`, `python3`, `lz4`, `cpio`.
* `TMPDIR` must not contain a space (`sanity.bbclass` hard-errors, and a symlink does not help).
* Ubuntu 24.04+: bitbake needs `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`.
* Strip `pyenv` from `PATH` before bitbake (its shims deadlock OE's python wrapper).
* **Cap parallelism or the host can freeze.** We lost a machine to three heavy compiles at once. Keep Chromium to a low `-j`, and run bitbake in a
  `systemd-run --user --scope` with a hard `MemoryMax` and `MemorySwapMax=0`. Do not add `MemoryHigh`: the throttling made `systemd-oomd` kill
  the whole scope.

## 2. Layers

Layers are pinned by `webOS-ports/webos-ports-setup`, branch **`wrynose`** (`conf/layers.txt`; bitbake 2.18, oe-core `wrynose`, meta-qt6 6.12; no
meta-clang). Follow the upstream LuneOS setup for a Halium device, then switch two layers to our branches:

```sh
# in the build dir's layer checkouts
cd meta-webos-ports && git remote add achunt https://github.com/achunt2143/meta-webos-ports.git && git fetch achunt
git checkout -b bluejay achunt/bluejay/hardware-fixes        # includes bluejay/integration-2026-10-28

cd ../meta-smartphone && git remote add achunt https://github.com/achunt2143/meta-smartphone.git && git fetch achunt
git checkout -b bluejay achunt/bluejay/integration-2026-10-28
git merge achunt/bluejay/samsung-lsi-host-netns             # conflicts only on the PR = "rNN" line: keep the higher
```

`meta-smartphone/meta-asus` does not declare `wrynose` compatibility; drop it from `BBLAYERS` if bitbake rejects it.
Do not put `TMPDIR`, `SSTATE_DIR` or `DL_DIR` on a path with spaces. Keep `cache/hashserv.db` next to your sstate.

## 3. Rootfs (generic `halium-arm64`)

```sh
MACHINE=halium-arm64 bitbake -k luneos-dev-image
```

* `-k` keeps going after a failure so you get one list of failures at the end, instead of an idle build hours in.
* `MACHINE=bluejay` is **not** the rootfs machine. It exists only for the initramfs and boot image. A recipe scoped `:bluejay` is silently skipped
  in the rootfs, and the build still succeeds. Per-device behaviour belongs in `luneos-device-config` adaptations or runtime gates.
* The bluejay adaptation (`gbinder` API 36, `ro.product.product.*`, torch) lives in
  `meta-luneos/recipes-core/luneos-device-config/luneos-device-config/adaptations/bluejay/`.
* Output is under `tmp*/deploy/images/halium-arm64/`. **(unverified)** The exact rootfs filename and format were not recorded; our flashed
  sets used a plain ext4 file named `rootfs.img` taken from this build. If you only get a tarball, you must produce an ext4 image yourself.

Quick install for the hardware fixes is in section 9. To build the test suite into the image instead, see [../hwtest/README.md](../hwtest/README.md).

## 4. Boot image

The boot image is **header v4**: GKI kernel + initramfs + cmdline. Three inputs.

**4a. Initramfs.** From the `bluejay` machine in meta-smartphone:

```sh
MACHINE=bluejay bitbake initramfs-android-image
```

This initramfs (`initramfs-scripts-halium`) resolves the module dependency order itself and grows userdata from sysfs, so it does **not** need
`overlay/init-gki-modules.diff`. It must include meta-smartphone `a40ea6aa` (the pkvm modprobe guard), which is on `bluejay/integration-2026-10-28`.
Without it the boot panics ~13 s in (BOOT-FIXES #6). Herrie's own prebuilt kit still has the unguarded shim.

**4b. Kernel.** Either:

* **reuse a working kernel.** Extract `kernel` from any boot image that boots (Herrie's, or ours) with AOSP `unpack_bootimg.py`. His kernel config matches
  ours except that `MODULE_SIG_PROTECT` and `TRIM_UNUSED_KSYMS` are off, and it works. This is what our flashed sets did; or
* **build it:** `luneos-bootimg-bluejay` (branch `initial-bringup`) `./build-bootimg.sh <initramfs.cpio.gz>`. It syncs Google's
  `android-gs-bluejay-6.1-android16` manifest, pins ACK to `android14-6.1-2026-06_r7`, applies `luneos_defconfig` and the GKI protected-symbol
  patch, and builds with bazel. The kernel is copied to `work/Image.lz4` **before** the script patches the initramfs, and that patch targets the
  old scarthgap `init`. With a Yocto initramfs it may fail after the kernel is built; that is harmless, take `work/Image.lz4` and ignore the images
  it would have packed. Read the `luneos_defconfig` comments before adding options: `SYSVIPC`, `FANOTIFY` and `NET_L3_MASTER_DEV` change core
  struct layouts and make **every** stock vendor module fail to load.

**4c. Pack with a cmdline.**

```sh
python3 mkbootimg.py --header_version 4 \
    --kernel Image.lz4 --ramdisk initramfs-android-image-bluejay.cpio.gz \
    --cmdline "ignore_loglevel printk.devkmsg=on keep_bootcon datapart=/dev/sda27" \
    --output boot.img
```

`mkbootimg.py` is in `android.googlesource.com/platform/system/tools/mkbootimg` (run it from its own directory: it imports `gki`).
The bootloader passes this cmdline through. The Yocto machine config ships `ANDROID_BOOTIMG_CMDLINE = ""`, so a stock Yocto-built `boot.img` has **no
cmdline**; pack it yourself as above (BOOT-FIXES #1). Add `enable_adb` and `fastboot boot` the result for an initramfs debug build.

Sanity check: unpacking a boot image and repacking it with the same inputs reproduces it byte for byte, so you can bisect ramdisk changes cheaply.

## 5. Android rootfs

`android-rootfs.img` is the Halium 16 GSI (raw ext4, system-as-root). It is generic. Use the `android-system-image` recipe in meta-smartphone, or
the file from Herrie's fastboot kit. **(unverified)** which one our latest flashed set used; both are Halium 16 GSIs.

## 6. Userdata

```sh
build/make-userdata.sh rootfs.img android-rootfs.img userdata-luneos
```

It writes an ext4 image labelled `userdata` with `rootfs.img`, `android-rootfs.img` and the `.writable_image` marker, then an `img2simg` copy.
The image is deliberately smaller than the ~110 GB partition; the initramfs grows it on first boot.
Without `.writable_image` the rootfs mounts read-only.

## 7. Flash

```sh
adb reboot bootloader
build/flash.sh boot.img userdata-luneos.simg vbmeta.img
```

That runs `fastboot --disable-verity --disable-verification flash vbmeta`, then `flash boot`, `flash userdata`, `reboot`. Rules:

* Never `fastboot -w`. Never flash vendor_boot, dtbo or super.
* After a failed boot, `fastboot set_active <slot>` before the next try. Repeated failures burn the slot's retry counter and can mark it unbootable.
* Test a boot image first with `fastboot boot boot.img` where you can.
* If the phone stops enumerating on USB after a failed test, hold Power + Volume Down to reach the bootloader.

## 8. First boot and verification

Expected: adb in about 30 s, `systemctl is-system-running` = `running`, no failed units.

* **adb says `unauthorized` with no prompt.** By design: the devmode service answers adbd's key request with "no" while the screen is locked or developer mode
  is off, or for 30 s after a denial. Unlock the phone, then `adb kill-server; adb devices`. "Always allow" persists in `/var/lib/adbd/adb_keys`.
* **Reboot once and check again.** The Bluetooth/rfkill bug and the Wi-Fi MAC bug only appear on boots after the first.
* **Never reached userspace?** Boot something that works, then:

  ```sh
  mount -t pstore pstore /sys/fs/pstore
  tail -n 200 /sys/fs/pstore/console-ramoops-0      # previous boot's console, panic included
  cat /proc/bootconfig | grep bootreason            # e.g. kernel_panic
  ```
  pstore is never mounted for you, and an unmounted pstore looks exactly like "no panic recorded".

| What you see | Likely cause | See |
|---|---|---|
| Boots to nothing, no rootfs | no `datapart=` in the cmdline | BOOT-FIXES #1 |
| Userdata empty or read-only rootfs | flashed without the populated image, or no `.writable_image` | #2 |
| `validate_descr: unexpected status 1`, AoC `Offline` | Trusty module order | #3 |
| reboot every ~40 s, `trusty crashed` | `storageproxyd` restarted while Trusty is using it. Do **not** move `/mnt/vendor/persist/ss/0` | #4 |
| reboot every ~32 s, `gpu_dvfs_kctx_init` | mali_kbase in the container | #5 |
| panic ~13 s in, `exynos4_timer_resources` | unguarded pkvm modprobe shim | #6 |
| reboot ~40 s, `dhd_ioctl_entry_local` | bcmdhd P2P wdev | #7 |
| healthy boot, no UI, `surface-manager` hangs | PmLogLib lock leak | #9 |

## 9. Hardware test suite

```sh
cd hwtest && ./install.sh            # adb push; the first install needs one reboot
adb shell luneos-hwtest run all      # every automatic test; exit 1 if any failed
```

`hwtest/COOKBOOK.md` explains each test. A failing test with a `known` note is a diagnosed defect of the port, not a regression.
The hardware fixes (haptics, torch, GNSS, barometer, camera, rootfs grow) and their patches are in [../fixes/README.md](../fixes/README.md);
they are already in the `bluejay/hardware-fixes` branch.

## 10. Known open issues

* **Fingerprint**: works since 2026-12-22 with the `bluejay-trusty-storage-fixup` recipe and an intact Trusty vault. If yours is broken, see [fingerprint-recovery](../fingerprint-recovery/README.md).
* **Cellular with a SIM**: everything up to the SIM is verified; voice/SMS depend on the carrier (IRadio 1.4, no IMS stack).
* **Suspend** works but is blocked on a bench phone by a wake lock and `suspend_with_charger = false`.
* **Waydroid** runs with software GL (Mali is kbase here, no DRM render node).
