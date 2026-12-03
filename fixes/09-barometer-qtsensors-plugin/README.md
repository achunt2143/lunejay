# 09 The barometer reaches Qt apps (QPressureSensor backend in the sensorfw plugin)

**State:** live on the phone and verified (2026-11-23). Patches written; the plugin was cross-built with the recipe's own
environment (`tools/oe-build.sh`) for the live test, and the recipe with the patch is built by bitbake (`do_patch` needs the
`Upstream-Status` header, which both patches carry).

## Problem

`luneos-hwtest sensors.pressure` failed with "no barometer backend". The Pixel 6a has an ICP10101 barometer. The earlier note
that "sensorfwd registers no pressure sensor" was wrong: the whole chain works up to sensorfwd, only the last hop is missing.

| Hop | State |
|---|---|
| Android sensors HAL | has the barometer |
| sensorfw hybris pressure adaptor + `pressuresensor` plugin | installed and working: `availableSensorPlugins` lists `pressuresensor` |
| sensorfw client library | `qt-api/pressuresensor_i` exists, `libsensorclient-qt6` exports `PressureSensorChannelInterface` |
| **QtSensors plugin `libqtsensors_sensorfw.so`** | **no `QPressureSensor` backend, and none in `Sensors.conf`** |

Checked straight on the bus (no Qt involved):

```
busctl --system call com.nokia.SensorService /SensorManager local.SensorManager loadPlugin s pressuresensor      # b true
busctl --system call com.nokia.SensorService /SensorManager local.SensorManager requestSensor sx pressuresensor $$   # i 11
busctl --system call com.nokia.SensorService /SensorManager/pressuresensor local.PressureSensor start i 11
busctl --system call com.nokia.SensorService /SensorManager/pressuresensor local.PressureSensor pressure         # (tu) 0 98888
busctl --system call ... releaseSensor six pressuresensor 11 $$
```
98888 Pa (988.9 hPa), moving by a pascal between reads; data range 0..110000 Pa, resolution 0.01.

## Fix

`SensorfwPressureSensor` (`sensorfwpressuresensor.{h,cpp}`), a copy of `SensorfwLightSensor`'s shape: it listens to
`PressureSensorChannelInterface::pressureChanged(Unsigned)`, sets `QPressureReading::pressure` (sensorfw and Qt both use
pascals, no conversion) and the timestamp, takes the output ranges from the daemon, default rate 5 Hz. Registered in `main.cpp`,
added to `CMakeLists.txt` and the qmake `sensorfw.pri`, and `QPressureSensor=sensorfw.pressuresensor` goes into `Sensors.conf`
(the plugin only registers the types listed there).

No sensorfw change was needed.

## Files

| File | What |
|---|---|
| `0001-Add-a-QPressureSensor-backend.patch` | `git am` patch against `webOS-ports/qtsensors-sensorfw-plugin` (applies on master 4fbf12f, checked) |
| `0002-qtsensors-sensorfw-plugin-add-a-QPressureSensor-backend.patch` | layer patch: carries 0001 as a recipe patch (`recipes-qt/qt6/qtsensors-sensorfw-plugin/`) and adds it to `SRC_URI` |

## Apply

```
cd ~/luneos-build/webos-ports/meta-webos-ports
git am ~/LuneOS/bluejay/hwtest/fixes/09-barometer-qtsensors-plugin/0002-*.patch      # or git apply -p1
bitbake qtsensors-sensorfw-plugin
```
Or, in the plugin's own checkout: `git am 0001-*.patch` (the better home, see Upstream).

## Rebuild without bitbake (what was done here)

```
git clone <plugin work dir sources> scratch/plugin-src && git -C scratch/plugin-src am 0001-*.patch
fixes/tools/oe-build.sh qtsensors-sensorfw-plugin scratch/plugin-src scratch/plugin-build      # 25 s
aarch64-webos-linux-strip -o libqtsensors_sensorfw.so.new scratch/plugin-build/libqtsensors_sensorfw.so
```
`oe-build.sh` re-runs bitbake's saved `temp/run.do_configure` / `run.do_compile` with the source and build directories swapped.

## Live install (done on the phone)

Never overwrite a loaded plugin in place (the compositor and others have it mapped): push beside it and `mv` over it.
```
cp -p /usr/lib/plugins/sensors/libqtsensors_sensorfw.so /var/lib/luneos-fixup-backup/libqtsensors_sensorfw.so.orig   # and Sensors.conf.orig
adb push libqtsensors_sensorfw.so.new /usr/lib/plugins/sensors/libqtsensors_sensorfw.so.new ; adb shell mv -f ….new ….so
adb push Sensors.conf /etc/xdg/QtProject/Sensors.conf.new ; adb shell mv -f ….new /etc/xdg/QtProject/Sensors.conf
```
Processes started before this keep the old plugin until they restart; a client asking them for a pressure sensor just gets an
error, nothing crashes. No reboot needed for new processes.

## Evidence / test

`QT_QPA_PLATFORM=offscreen qml --apptype core probes/sensors.qml` -> `SENSOR pressure backend=true active=true reading=[98878,0]`.
`luneos-hwtest run sensors` -> accel, gyro, proximity, light, **pressure 989 hPa** pass (magnetometer still warns, see the
integration notes). `sensors.pressure` fails if there is no backend or the reading is outside 300..1100 hPa.

## Limits

* The temperature of the ICP10101 is not exposed (`QPressureReading::temperature` stays 0): sensorfw's pressure channel carries
  one value. `humiditysensor`, `temperaturesensor` and `stepcountersensor` plugins are not available in sensorfwd on this device
  (logged at start); the HAL has no such sensors apart from the step counter virtual sensor.
* No altitude or calibration: raw ambient pressure only.

## Upstream check (to do, after all hardware works)

* `webOS-ports/qtsensors-sensorfw-plugin` is where this belongs: no branch of the local mirror (master, herrie/6.5, herrie/qt6,
  tofe/fixes, PRs 1-10) has a pressure backend. Offer 0001 there and drop 0002 once the recipe's SRCREV includes it.
* Does Herrie's image already contain a plugin with `QPressureSensor`? His 20261115 kit: check `Sensors.conf` in the rootfs
  (not done).
