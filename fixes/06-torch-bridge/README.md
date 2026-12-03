# 06 The torch (flash LED) works through the Android camera HAL

**State:** live on the phone, verified end to end from a cold boot (2026-11-23). Both layer patches apply with `git am` and
the recipe is built by bitbake (`halium-torch-bridge_1.0-r0_aarch64-halium.ipk`: the binary, the unit with its preset, the tmpfiles entry). **The LED lights (confirmed by the user, 2026-11-23);** `torch.light` is recorded as passed. The chip state is the objective check, see Evidence.

## Problem

`torchd` answered `available: false` and `luneos-device-config` hid the Torch app. The flash is an LM3644 behind Google's LWIS
camera framework (`/dev/lwis-flash-lm3644`, ioctl only, no `/sys/class/leds` node), so none of nyx's torch backends (LED class,
MediaTek `/dev/flashlight`, Samsung `rear_flash`) applies. The only thing that can switch it is the camera HAL.

## How it works

```
Torch app / shell ──> torchd ──> nyx NYX_DEVICE_LED "Torch" ──write "1"/"0"──> /run/torch-bridge/switch
                                                                                        │ inotify
                              LM3644 <── LWIS <── camera HAL <──gbinder (AIDL)── halium-torch-bridge
                                                  ICameraDevice.setTorchMode(on)
```

* nyx's `led_torch` module (`nyx-modules`, `src/led_torch/led_torch.c`) already drives "a torch_path in nyx.conf that names a
  plain file rather than an LED directory" as an on/off switch (`TORCH_BACKEND_SWITCH_FILE`, writes `1` or `0`). The file must
  exist when torchd opens nyx, so it is created at early boot by tmpfiles. Nothing in nyx or torchd changes.
* `halium-torch-bridge` (`halium-torch-bridge.c`, ~390 lines, glib + libgbinder) watches that file and calls
  `ICameraProvider.getCameraIdList()`, then `getCameraDeviceInterface(id)` for each id and `ICameraDevice.setTorchMode(on)` on
  the first one that accepts it (a camera without a flash answers `OPERATION_NOT_SUPPORTED`; on bluejay it is
  `device@1.1/internal/0`). It reconnects after the provider restarts, and switches the torch off when it stops.
* The provider is `android.hardware.camera.provider.ICameraProvider/internal/0` (AIDL, frozen v3). AIDL transaction codes are
  `FIRST_CALL_TRANSACTION + the method's position in the .aidl`: ICameraProvider 1 setCallback, 2 getVendorTags, 3
  getCameraIdList, 4 getCameraDeviceInterface; ICameraDevice 7 setTorchMode. Re-check them against the vendor's
  `aidl_api/.../current` if a vendor update moves the provider to a newer interface version.
* It needs gbinder to speak AIDL (ApiLevel 36 here, written by `luneos-device-config` as `/etc/gbinder.d/10-luneos-device.conf`)
  and `/dev/binder` from the container.
* Which device uses it is one line of the adaptation: `deviceinfo_torch_sysfs_path="/run/torch-bridge/switch"` in
  `adaptations/bluejay/deviceinfo`. `30-nyx-conf` turns that into `[module.led] torch_path`, `35-torch-app` keeps the Torch app
  visible because of it, and the bridge's unit has `ExecCondition=` on that line in `/etc/nyx.conf`, so it is skipped
  (not failed) on every device that does not set it.

## Files

| File | Goes to | What |
|---|---|---|
| `halium-torch-bridge.c` | built, `/usr/sbin/halium-torch-bridge` | the daemon |
| `halium-torch-bridge.service` | `/usr/lib/systemd/system/` | After device-config and the container; `ExecCondition` on nyx.conf |
| `halium-torch-bridge.tmpfiles` | `/usr/lib/tmpfiles.d/halium-torch-bridge.conf` | `/run/torch-bridge/switch`, mode 0666, contents `0` |
| `recipe/halium-torch-bridge_1.0.bb` | `meta-luneos/recipes-support/halium-torch-bridge/` | the recipe (sources in `…/halium-torch-bridge/`) |
| `0001-luneos-device-config-bluejay-…patch` | `meta-webos-ports` | adaptation line + header comment; `luneos-device-config` PR r13 -> r14 |
| `0002-halium-torch-bridge-add-the-camera-HAL-torch-bridge.patch` | `meta-webos-ports` | recipe + its files + `halium-torch-bridge` in `LIBHYBRIS_RDEPENDS` of `packagegroup-luneos-extended` |
| `build.sh` | dev only | cross-builds the binary with bluebinder's recipe-sysroot (same trick as `camera-probe/build.sh`) |

## Apply to the layers

```
cd ~/luneos-build/webos-ports/meta-webos-ports
git am ~/LuneOS/bluejay/hwtest/fixes/06-torch-bridge/000[12]-*.patch      # or: git apply -p1 <file>
bitbake halium-torch-bridge luneos-device-config                         # then the image as usual
```

## Live install on a phone without the new image

```
adb push halium-torch-bridge /usr/sbin/            # chmod 755
adb push halium-torch-bridge.service /usr/lib/systemd/system/
adb push halium-torch-bridge.tmpfiles /usr/lib/tmpfiles.d/halium-torch-bridge.conf
adb shell mkdir -p /usr/share/luneos/adaptations/bluejay
adb push <patched adaptations/bluejay/deviceinfo> /usr/share/luneos/adaptations/bluejay/deviceinfo
adb shell 'systemctl daemon-reload; systemctl enable halium-torch-bridge.service'; adb reboot
```
(Herrie's 20261115 image ships no `adaptations/bluejay`, so the whole `deviceinfo` is new there.) All of this is on the phone now.

## Evidence

After a cold reboot: journal `using adaptation bluejay`, `nyx [module.led] torch_path -> /run/torch-bridge/switch`; the bridge
unit active and `torch is camera device@1.1/internal/0 (off)`; `torchd getStatus` -> `available: true`; the Torch app not hidden;
`systemctl is-system-running` -> `running`, nothing failed.

`luna-send luna://org.webosports.service.torch/set '{"on":true}'`, two seconds, `{"on":false}` while reading the flash chip:

* `/sys/kernel/debug/lwis/flash-lm3644/dev_info`: `State: Disabled` -> `Enabled` -> `Disabled`.
* `io_history` (the I2C traffic LWIS did): `MODIFY offset 8`, `WRITE offset 3 val 178`, `WRITE offset 5 val 148` (twice), then
  `MODIFY offset 1` (the enable register) at 49.2436 s after boot and again at 51.3007 s, 2.06 s later, which is the `sleep 2`.
* `dmesg`: `lwis lwis-flash-lm3644: Device disabled` on each off. (There is no matching "enabled" line.)

Tests (`luneos-hwtest run torch.service,torch.chip`): `torch.service` (torchd `available`), `torch.chip` (the Enabled/Disabled
check above, risk `light`: the LED is on for 2 s), `torch.light` (manual: does the LED light).

## Limits

* On/off only. The torch current is whatever the HAL programs (LED1 torch register 0x05 <- 0x94); the switch backend has no
  brightness. The Torch app is a plain toggle anyway (and switches the LED off when its card closes).
* If the camera is open (a camera app, or the HAL busy) `setTorchMode` fails and the bridge logs it; the next write retries.
* The torch stays on across screen-off if left on; nothing turns it off on suspend.
* An unauthenticated world-writable switch (0666) means any local process can toggle the flash. LuneOS runs services as root
  anyway; tighten the tmpfiles mode if that ever changes.

## Upstream check (to do, after all hardware works)

* `nyx-modules-hybris` already has a torch path through droidmedia (`droid_media_camera_set_torch_mode()`), deliberately off
  for `halium-arm64` because that symbol exists only in the 16.0 GSI's libdroidmedia (see the comment in
  `nyx-modules-hybris.bb` and `nyx-modules/halium-arm64.cmake`). This bridge does not need droidmedia, which suits an image
  that must boot on stock vendors.
* Does Herrie's tree have anything for a camera-HAL torch, or an adaptation for bluejay? (His 20261115 kit has neither.)
* The switch-file backend in `led_torch.c` is Herrie's; the bridge is a consumer of it. Candidate upstream shape: the daemon
  as a halium recipe, the one-line adaptation, and the packagegroup entry.
