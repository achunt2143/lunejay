# 05 Vibration: nyx haptics for force-feedback-only devices (Pixel 6a cs40l26)

**Problem.** Every `com.palm.vibrate` call failed with "Unable to vibrate"; LunaHaptics logged
`NYXHAPTICS_NODEVICE_ERR Could not find a vibrator device`. Notifications, dialpad taps and ringtones were silent.

**Cause.** The haptics module (`src/haptics_timedoutput/haptics.c` in nyx-modules) knows three backends: a `timed_output`
device, a leds-class `vibrator`, and an input force-feedback device at ONE hardcoded path
(`/dev/input/by-path/platform-vibrator-event`, the PinePhone Pro's) that only ever gets an `FF_RUMBLE` effect and relies on the
effect's play count for patterns. The Pixel 6a's Cirrus **cs40l26** is the input device `cs40l26_input` on `/dev/input/event2`,
no by-path link, `EV_FF` with `FF_PERIODIC` (`FF_SINE`, `FF_CUSTOM`) and `FF_GAIN` only, no `FF_RUMBLE`. Its driver plays an
effect once whatever play count is written (accelerometer: 3 requested pulses = 1 burst), and treats `FF_GAIN` as a percentage
(`Gain value 65535 % out of bounds`).

**Fix.** Patch `0002-...patch` (against nyx-modules as the recipe builds it, i.e. with `0001-led_controller-...` applied):
`open_ff_device()` (nyx.conf `[module.haptics] ff_device=`, else the old link, else a scan of `/dev/input/event*` for the first
FF node not on USB/Bluetooth), `FF_PERIODIC`/`FF_SINE` buzzes when there is no `FF_RUMBLE` (`ff_period_ms` default 6,
`ff_magnitude` default 0x6000), patterns timed by the module's own timers, effects always removed after use. `FF_RUMBLE`
devices behave as before. No new dependency; no per-device config needed (autodetect), the nyx.conf keys are for tuning.

**Recipe.** `meta-luneos/recipes-webos-ose/nyx-modules/nyx-modules/`: add the patch file, and in `nyx-modules.bb`
`SRC_URI += "file://0002-haptics-drive-force-feedback-devices-that-only-do-FF_PERIODIC.patch"` next to the existing 0001 line,
`PR` r58 -> r59. `patch -p1 --dry-run` passes on the unpacked recipe source. Built with the recipe's own cross toolchain
(`recipe-sysroot-native`, same NEEDED libraries as the shipped module); the binary is kept here as
`nyxHapticsMain.module.aarch64` (112 KB).

**Live on the phone.** Original saved as `/var/lib/luneos-fixup-backup/nyxHapticsMain.module.orig`.
```
adb push nyxHapticsMain.module.aarch64 /usr/lib/nyx/modules/nyxHapticsMain.module
adb shell 'chmod 755 /usr/lib/nyx/modules/nyxHapticsMain.module; systemctl restart luna-haptics'
```
The journal then says `haptics: force feedback on /dev/input/event2 (FF_PERIODIC sine)`.

**Test, with no human needed.** `luneos-hwtest run haptics` (`haptics.luna`, `haptics.accel`, `haptics.evdev`). `haptics.accel`
starts `probes/accel-trace.qml`, buzzes through `com.palm.vibrate` and `tools/accel-analyze.js` compares the z-axis shaking
in 100 ms windows: a buzz on a desk is ~3.7-4.0, a phone at rest 0.01-0.06. Measured through the webOS service: one 300 ms
`vibrate` = one burst; the named effect `alert` (3 x 500 ms on, 500 ms off) = three bursts ~600 ms long, ~400 ms apart.

**Upstream check (to do).** Is the force-feedback branch in webOS-ports/nyx-modules master still the by-path one?
