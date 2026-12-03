# Fix ledger (bluejay / Pixel 6a on LuneOS)

Every fix applied to the phone, how to carry it into the layers, and how it is tested. Each directory has a README (problem, fix, files, apply, evidence).

**State (2026-12-03):** the layer-side patches are committed on `achunt2143/meta-webos-ports` branch `bluejay/hardware-fixes` (fixes 01, 05, 06, 07, 09, 10, 13) and
`achunt2143/meta-smartphone` branch `bluejay/samsung-lsi-host-netns` (fix 02). The source patches for 05, 09 and 10 are branches on forks of `nyx-modules`,
`qtsensors-sensorfw-plugin` and `nyx-modules-hybris`. No upstream PRs are open. See [../docs/REPOS-AND-BRANCHES.md](../docs/REPOS-AND-BRANCHES.md).

Compiled binaries (the built haptics module, the torch bridge) are not in this repo; rebuild them from source with each fix's `build.sh` or `tools/oe-build.sh`.
Paths such as `~/luneos-build/...` in the scripts and READMEs are the original author's workstation layout.

| # | Area | State | Layer artifact | Test (`luneos-hwtest run <id>`) |
|---|---|---|---|---|
| 01 | connman adapter fails the unit on modprobe | live + patch | patch (webos-connman-adapter PR r25->r26) | no failed units (`sys.*`) |
| 02 | container loses the host netns (modem, Goodix, 30 s boot) | live + patch | patch against `mount-android.sh` | `cell.*`, boot time |
| 03 | Waydroid CHECKSUM target | committed locally in meta-webos-ports | format-patch | waydroid group |
| 04 | bluebinder wait/post scripts | committed locally in meta-webos-ports | format-patch | `bt.*` |
| 05 | haptics: evdev force feedback (`cs40l26`) | live + patch + built module | nyx-modules patch | `haptics.luna`, `haptics.accel`, `haptics.evdev` |
| 06 | torch through the camera HAL | live + 2 patches + recipe; LED confirmed by the user | `0001`, `0002` | `torch.service`, `torch.chip`, `torch.light` |
| 07 | rootfs.img grows when full | live + recipe draft | recipe draft | `sys.rootfs_free` |
| 08 | Google UDFPS calibration | live (`mfg_data`) | none (device data) | fingerprint still blocked by Trusty tdp |
| 09 | barometer (QPressureSensor backend) | live + 2 patches | `0001` plugin, `0002` layer | `sensors.pressure` |
| 10 | GNSS AIDL backend | live + 2 patches; outdoor fix confirmed by the user | `0001` source, `0002` layer | `gnss.nyx`, `gnss.engine`, `gnss.fix` (manual) |
| 11 | magnetometer (read ~170 uT at first) | resolved: reads 48 uT once the phone is moved, HAL calibration works | none needed | `sensors.mag` |
| 12 | power policy (bench vs field) | documented | none | `pm.*` |
| 13 | camera (photo and video, both cameras) | works through gst-droid/droidmedia; the missing `ro.product.product.*` fixed | `0001` (adaptation) | `camera.*` (still, front, video, video_front, props, ...) |
| 14 | cellular up to the SIM | verified without a SIM (7 pass); SIM tests written, skip until a SIM; first-SIM checklist | none | `cell.*` |
| 15 | Bluetooth stuck at "initializing": bluebinder treats an early ENXIO as HAL death, then `close()` crashes the uninitialized HAL | diagnosed (Android 12 base), workaround `systemctl restart bluebinder`; no patch yet | proposed bluebinder change | `bt.*`, plus `close reply` count over several boots |

Tools: `apply-series.sh` (the whole layer series), `tools/mkpatch.py` (layer patch from files, checks it applies), `tools/oe-build.sh` (cross-build a modified source tree with a
recipe's saved bitbake environment, no bitbake), `tools/gen-cookbook.sh`, `tools/udfps-calibrate.sh`.
Generic "how to apply": `git am <patch>` (or `git apply -p1`) in `meta-webos-ports` / `meta-smartphone`, bump the recipe's `PR` where it has
one, `bitbake <recipe>`. Carried local commits: meta-webos-ports 13, meta-smartphone 3 (see `PATCH-INVENTORY-AND-UPSTREAM-PLAN.md`).

## Still open

* **Bluetooth startup race (15):** needs a bluebinder change; workaround is restarting `bluebinder`.
* **Power (12):** documented; nothing to fix (bench policy: `suspend_with_charger = false`, the `luneos-adb` wake lock).
* **Fingerprint (08):** blocked by Trusty `tdp` (RPMB-authoritative, no intact copy); factory calibration is installed.
* **Cellular (14):** everything up to the SIM is verified; waiting for a SIM for `cell.network`, `cell.signal`, `cell.data` and the manual call/SMS check (carrier limits in 14).

## Validation

* The layer patches (marked in the table) apply in order with `./apply-series.sh` (`git am`; `--check` does it in a throwaway clone).
* The new and changed recipes were built with bitbake through `~/luneos-build/build-bluejay-wrynose.sh` on 2026-11-23 (the layer tree
  patched, built, then restored to clean): halium-torch-bridge, luneos-rootfs-grow, hwtest, luneos-device-config, webos-connman-adapter,
  nyx-modules, nyx-modules-hybris, qtsensors-sensorfw-plugin. It caught two things `git apply --check` cannot: this OE release fails
  `do_patch` on a recipe patch without an `Upstream-Status:` header (all carried patches have `Upstream-Status: Pending`), and
  `pulseaudio-utils` is not a package here (`pulseaudio-misc`).
* Not built: an image with all of this in it, and the 02 patch (it targets a newer `mount-android.sh` than the layer's).
* `luneos-hwtest run all` on the phone after all the fixes (2026-11-23, evening): 79 pass, 3 warn (no SIM, the adb wake lock, the microphone level in a quiet room),
  2 fail (`sec.tdp`, `fp.calibration`: the Trusty tdp problem), 3 skip (SIM-gated), 18 manual. The four risky camera captures (`camera.still`, `camera.front`,
  `camera.video`, `camera.video_front`) pass when run explicitly.

## Confirmed by the user (2026-11-23)

Torch LED lights; GNSS position fix outdoors; haptics feel right (`haptics.feel` passed in the app); magnetometer in range after moving the phone.
Still to confirm by a person: the Camera app's UI and web camera (`camera.capture`, `camera.web`).
