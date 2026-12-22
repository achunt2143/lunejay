# 08 Google's fingerprint calibration installer, as a script

Not a patch: a procedure. `tools/udfps-calibrate.sh` runs the whole sequence from a host with fastboot (see its header).
Facts, measured 2026-11-23 on the Pixel 6a (bootloader bluejay-16.4-14097577, unlocked):
* the bootloader answers `fastboot oem udfps get-cal-url` and `get-cal-url-chip` with two URLs on
  `storage.googleapis.com/hardware-mfg-data-ext-sacal/`, both 595,524 bytes, uploaded at manufacture (2022-08-27), identical
  but for a ~78 byte header; the web page tries `<unique>_<chip>.signed.cal` (404 for the 6a), then the unique file;
* `fastboot stage` + `oem udfps update-cal` prints `signature validation:passed`; the bytes land at offset 0x8000 of LUN `sdd`
  (partition `mfg_data`, empty before);
* the Goodix HAL (`libgf_hal.so`, `DataSynchronizer::injectMtCali`) reads `/dev/block/by-name/mfg_data` at start and injects
  it into the trusted app, which must store `LHBM_gf_cali_0.so` & co. in Trusty **tdp**.

**What it did NOT fix.** Enrollment still stops at `GF_ERROR_CALIBRATION_NOT_READY (1094)` because Trusty's persist storage
is unusable here: tdp keeps its super blocks in RPMB (version 2, root block 1810) and the file `/mnt/vendor/persist/ss/0` does
not match; `td` is cleared when its file is empty, **`tdp` is never auto-cleared** (Trusty `block_device_tipc.c`: the tdp
`fs_init` flags are NONE), so only a matching persist file or a factory re-provision revives it. See
`memory/bluejay-google-udfps-calibration-tool.md` and COOKBOOK 4.9. Checks: `luneos-hwtest run fp,sec.tdp`.

**Update 2026-12-22: solved without a factory repair.** The matching version of the tdp file was still in deleted space on the persist
partition. Rebuilt, it loads the calibration, and enrolling and matching work on stock Android and in LuneOS. **Never move or replace
`/mnt/vendor/persist/ss/0`.** The statements below that this needs a Google repair are out of date.
Full story and tools: [fingerprint-recovery](../../fingerprint-recovery/README.md).

**Done 2026-12-22:** LuneOS booted with the storageproxyd restart fix, and a finger enrolls and unlocks there. Not a candidate for upstream.

## Backups re-checked (2026-11-23)

`~/LuneOS/bluejay-device-backup` holds no pre-damage copy of the tdp file: the 30 Aug userdata tar has only the 47 unencrypted entries of `/data`; the 7 Sep repaired tar has `/data/vendor/ss/0` (0 bytes) and `/data/vendor/ss/persist`, which is a symlink to `/mnt/vendor/persist/ss` (the persist partition); the 30 Aug `partitions/` set has no persist image. The only copies of persist are from 22-23 Nov, after the damage.

## Stock Android test (2026-11-23)

Rooted stock Android was flashed to study the calibration from Android. It does not boot any more: it boot-loops once and lands in recovery (`reboot,recovery`), with `persist/ss/0` empty and with the old 8 MB file written back. On 2026-09-07, before the Trusty damage, the same recipe booted. Most likely the first boot cannot create its disk-encryption key through KeyMint on the broken Trusty storage. So both Android and the fingerprint need a Google repair. LuneOS was restored from the backup in `~/LuneOS/bluejay-device-backup/pre-android-flash-20261123/` (persist via `fastboot flash persist`, then the kit plus the backed-up rootfs and data); the suite is back to its baseline.
