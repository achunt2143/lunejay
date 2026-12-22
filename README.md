# lunejay

LuneOS on the **Google Pixel 6a (bluejay, Tensor GS101)**: the notes, fix patches and hardware test suite from the bring-up.

| Where | What |
|---|---|
| [docs/BOOT-FIXES.md](docs/BOOT-FIXES.md) | every fix that gets the phone booting, with symptom, cause, commit, and whether it depends on the Android version |
| [docs/BUILD-GUIDE.md](docs/BUILD-GUIDE.md) | source to flashed phone: layers, rootfs, boot image, userdata, flash, first-boot checks, pstore debugging |
| [docs/REPOS-AND-BRANCHES.md](docs/REPOS-AND-BRANCHES.md) | which fork and branch holds each fix, and how to combine them |
| [boot-fixes/](boot-fixes/) | write-ups and helper for the GPU (`mali_kbase`) and Wi-Fi P2P panics |
| [fixes/](fixes/README.md) | post-boot hardware fixes 01-14 (haptics, torch, GNSS, barometer, camera, rootfs grow, cellular) as patches with READMEs |
| [fingerprint-recovery/](fingerprint-recovery/README.md) | how the broken fingerprint reader was brought back: what broke it, how to recover it, how not to break yours, and the tools |
| [hwtest/](hwtest/README.md) | `luneos-hwtest`: a test menu in the LuneOS look plus a CLI, 117 tests, with a cookbook |
| [build/](build/) | `make-userdata.sh` and `flash.sh` |
| [docs/history/](docs/history/) | the original patch inventory and diagnoses (partly superseded) |

## State

The phone boots LuneOS with working display, Wi-Fi, Bluetooth, audio, camera, GNSS, haptics, torch, barometer and sensors.
Open: fingerprint (works again on stock Android since 2026-12-22, see [fingerprint-recovery/](fingerprint-recovery/README.md); not yet tried in LuneOS), and cellular with a SIM (untested, no SIM).
Base: Halium 16 vendor, 6.1.172 android14 GKI kernel, LuneOS `wrynose`. Nothing was tested on an Android 12 base.

## Related repos (all `achunt2143`)

`meta-webos-ports` and `meta-smartphone` (layer branches), `luneos-bootimg-bluejay` (kernel and boot image scripts), and forks of
`nyx-modules`, `nyx-modules-hybris` and `qtsensors-sensorfw-plugin` (source patches). Details and branch names are in
[docs/REPOS-AND-BRANCHES.md](docs/REPOS-AND-BRANCHES.md). Upstreams are Herrie's and the webOS-ports organisation's repos.

## Licence

Scripts and the test suite carry `SPDX-License-Identifier` headers (mostly GPL-3.0-or-later; the sensor and nyx patches follow their upstream
projects' licences). There is no top-level `LICENSE` file yet.

No Google proprietary files are included: no vendor modules, no firmware, no factory-image content. The `mali-kbase-fixup` helper patches a copy of
your own device's module at boot.
