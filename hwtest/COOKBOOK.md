# LuneOS hardware test cookbook (Pixel 6a "bluejay")

How to check every piece of the phone, what a good result looks like, and what is known to be broken.
Written during the 2026-11-23 full integration check of Herrie's `20261115` image
(`luneos-dev-fastboot-package-bluejay-wrynose-20261115103204`, our patched boot image, kernel 6.1.172).

Everything here is also in the **hwtest suite**: the same checks, as data (`catalog/tests.js`), run by

| Front end | How |
|---|---|
| shell | `luneos-hwtest run all`, `run <group>`, `run <id>`, `report`, `list`, `open <page>` |
| Luna service | `luna://org.webosports.service.hwtest/{getCatalog,run,runTest,action,watchInput,...}` |
| app | **Hardware Test** on the launcher: a tile per area, interactive pages for screen, touch, keys, buzz, sound, sensors, torch |

Install on a device from the host: `./install.sh` (adb, root). A device that has never had the suite needs one reboot,
so the application manager notices the app (a rescan by hand is not possible: `scanApp` rejects every parameter shape tried).

---------------------------------------------------------------------------------------------------

## 1. Driving the device without hurting it

* **adb authorisation** is answered by the devmode service and silently refuses while the screen is locked.
  Unlock, then `adb kill-server; adb devices`. "Always allow" survives reboots.
* The screen is **PIN-locked**. Do not try to get past it: the app and the screenshots need the user to unlock it.
* Rootfs is read-write; edits to `/usr` persist. `/var` and `/home` are bind mounts from userdata. Back up first:
  our live fixes keep originals in `/var/lib/luneos-fixup-backup/`.
* **busybox here lacks**: `head -N` (use `sed -n 1,Np`), `timeout`, `paste`, `fold`, `od -A/-t` (use `hexdump -C`),
  `ls --time-style`. `pidof`, `awk`, `sed`, `jq`, `python3`, `node 22` exist.
* `adb reboot bootloader` does nothing: use `adb shell 'sync; reboot bootloader'`.
* `adb exec-out "... | gzip"` fails ("compressed data not written to a terminal"): pull raw with
  `adb exec-out "dd if=/dev/X bs=1M 2>/dev/null"`, gzip on the host, compare with `adb shell sha256sum /dev/X`.
* **Never** `grep -r` in `/var/lib/lxc/android` (it holds the mounted Android images; adb hangs for minutes).
  **Never** `pkill -f <pattern>` from a Bash that contains the pattern. `adb shell pkill -x grep` is fine.
* Never `fastboot -w` or flash userdata: userdata *is* the OS. Flash `boot` / `vbmeta` only.
* Backgrounding with `&` inside `adb shell` does not survive the shell exiting: use `systemd-run --unit=NAME ...`.
* The Android container is reached with `lxc-attach -n android -- /system/bin/<tool>` (`service list`, `getprop`, `logcat -d`).
  `logcat` rotates quickly; Trusty's own log ring is `/dev/trusty-log0` (a snapshot, not a stream).

## 2. Status of the build (2026-11-23)

`OK` works and is checked by a test; `PARTIAL` works up to a stated point; `BROKEN` has a known cause.

| Area | Status | Notes |
|---|---|---|
| Boot, systemd | OK | multi-user at 29 s (was 77-130 s, see 4.2). rootfs.img grown to 6 GiB online (fixes/07) |
| Display, backlight, sleep | OK | 1080x2400@60, off/on via `com.palm.display`, compositor screenshot works |
| Touch | OK (device) | STM FTS on spi11.0; the finger tests need a person (app) |
| Hardware keys | OK (device) | gpio_keys on event0; key test needs a person (app) |
| Haptics | OK | `com.palm.vibrate` works through the patched nyx haptics module (fixes/05); the shake is measured by the accelerometer (`haptics.accel`). Whether it *feels* right needs a person |
| Audio out and mic | OK | PulseAudio 17, droid sinks, 1 kHz tone, mic RMS ~130 |
| Sensors | PARTIAL | accel, gyro, proximity, light, barometer (989 hPa; fixes/09) OK; magnetometer reads ~170 uT with HAL accuracy 0 (fixes/11, needs a person) |
| Camera | OK (shell) | photo and video on both cameras through gst-droid/droidmedia (fixes/13); the Camera app UI and web cameras need a person |
| Torch | OK (chip) | `halium-torch-bridge` drives the LM3644 through the camera HAL (fixes/06); the flash chip switches Enabled/Disabled. LED seen by a person: not yet |
| Wi-Fi | OK | 5 GHz, P2P device, scan, DHCP, DNS, webOS connection manager (after the adapter fix) |
| Bluetooth | OK | bluebinder + hci0, scan finds devices |
| NFC | OK (service) | nfcd up, adapter `/nfc0`; tag read needs a tag |
| Cellular | PARTIAL | everything up to the SIM verified (baseband, RIL daemons, both ofono modems, LTE camping in limited service, telephony, APN data); **no SIM**, so registration, data, voice and SMS wait (fixes/14) |
| GNSS | PARTIAL | AIDL backend in the nyx gps module (fixes/10): engine, satellites and NMEA reach the location service; **no position fix seen yet** (indoors) |
| USB | OK | gadget `configured`, Type-C roles, peripheral manager; OTG needs a device |
| Battery, charger, thermal | OK | gauge, wear 99% of design, 37 C idle |
| Suspend | PARTIAL | works (RTC wake) with the display off; blocked on a bench phone, see 4.4 |
| Security HALs | OK | KeyMint (default + StrongBox), Gatekeeper, Weaver, SecureClock |
| Trusty persist storage (tdp) | BROKEN | RPMB super block does not match persist/ss/0; Trusty never auto-clears tdp |
| Fingerprint | BLOCKED | HAL, TA, biomd, service all up; calibration cannot be stored (tdp). Factory calibration is installed in `mfg_data` |
| Waydroid | OK | container up (frozen when idle), Android 13 boots |

## 3. The tests

The tables below are generated: `node engine/cli.js doc`. "Kind" is `auto` (runs by itself), `manual` (needs a person)
or `info`; a risk in brackets means `run all` skips it unless `--risky`.

<!-- catalog:begin -->
### System

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `sys.info` Build and kernel | info | cat /etc/os-release; uname -r; getprop ro.vendor.build.fingerprint (in the container) |  |  |
| `sys.boot` systemd state | auto | systemctl is-system-running | running | "starting" means a unit is stuck in start-pre/post; "degraded" that one failed |
| `sys.failed_units` No failed units | auto | systemctl --failed | empty |  |
| `sys.restart_loops` No service restart loops | auto | systemctl show --type=service -p Id -p NRestarts \| grep -B1 -v "NRestarts=0" | no unit restarted more than 3 times | webos-connman-adapter looped every 5 s (modprobe cdc_ether not found: modules live in /vendor_dlkm); fixed with "\|\| true" in webos-connman-adapter.sh |
| `sys.kernel` Kernel | auto | uname -r | 6.1.x (GKI android14-6.1) |  |
| `sys.memory` Free memory | auto | grep MemAvailable /proc/meminfo | >= 500 MiB available |  |
| `sys.swap` zram swap | auto | cat /proc/swaps | ~1.3 GiB zram |  |
| `sys.rootfs_free` Rootfs free space | auto | df -h / | >= 400 MiB free | rootfs.img is a 3.2 GB loop file and ~80% full; grow it (resize2fs) before installing more |
| `sys.userdata_free` Userdata free space | auto | df -h /userdata | >= 5 GiB free |  |
| `sys.clock` Clock is sane | auto | date; hwclock -r | year >= 2026 |  |
| `sys.boot_time` Boot time to multi-user | auto | systemd-analyze; systemd-analyze critical-chain | <= 75 s | was 77-130 s: ofono-binder-wait waited 30 s for a radio slot (container without the host network namespace), and surface-manager sometimes loses 90 s on its first start |

### Display

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `display.panel` Panel connected | auto | cat /sys/class/drm/card0-DSI-1/status | connected |  |
| `display.mode` Panel mode 1080x2400 | auto | cat /sys/class/drm/card0-DSI-1/modes | 1080x2400 |  |
| `display.backlight` Backlight device | auto | cat /sys/class/backlight/panel0-backlight/{brightness,max_brightness,bl_power} | max_brightness 4095 |  |
| `display.luna` Display service | auto | luna-send -n 1 -f luna://com.palm.display/control/getProperty '{"properties":["timeout"]}' | returnValue true |  |
| `display.power_cycle` Display off and on | auto (display) | luna-send -n 1 luna://com.palm.display/control/setState '{"state":"off"}' ; cat bl_power (4 = off, 0 = on) | off=4 on=0 (screen blinks) |  |
| `display.screenshot` Compositor renders a frame | auto | luna-send -n 1 -f luna://com.webos.surfacemanager/captureCompositorOutput '{"output":"/userdata/shot.bmp","format":"BMP"}' (a BMP despite the name; never write it to /tmp) | ~7.7 MB file |  |
| `display.lcd` Screen colours | manual | App: full-screen red, green, blue, white, black and a gradient; look for dead or stuck pixels and burn-in. |  |  |
| `display.brightness` Brightness range | manual | App: slider drives the raw backlight 1..4095; the screen must dim and brighten smoothly. |  |  |

### Touch

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `touch.device` Touch controller | auto | grep -A6 'Name="fts"' /proc/bus/input/devices; evtest /dev/input/event3 | STM FTS on spi11.0 |  |
| `touch.draw` Draw anywhere | manual | App: drag a finger over the whole screen; the trace must be continuous, with no dead zone. |  |  |
| `touch.multi` Multi-touch (5 fingers) | manual | App: put 5 fingers down; the counter must reach 5 and each point must follow its finger. |  |  |
| `touch.edges` Edges and corners | manual | App: touch every cell of the grid, corners and edges included, until all turn green. |  |  |

### Buttons

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `buttons.device` Key controller | auto | grep -A6 'Name="gpio_keys"' /proc/bus/input/devices; evtest /dev/input/event0 | gpio_keys (power, volume) |  |
| `buttons.keys` Power and volume keys | manual | App: press each hardware key; the service reads /dev/input/event0 and the key lights up. |  |  |

### Haptics

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `haptics.device` Haptic driver (cs40l26) | auto | grep -A6 cs40l26_input /proc/bus/input/devices  (B: FF= shows FF_PERIODIC, FF_SINE, FF_CUSTOM, FF_GAIN) | cs40l26_input on event2 |  |
| `haptics.hal` Android vibrator HAL | auto | lxc-attach -n android -- /system/bin/service list \| grep -i vibrator | IVibrator/default registered |  |
| `haptics.luna` webOS vibrate service | auto (buzz) | luna-send -n 1 -f luna://com.palm.vibrate/vibrate '{"period":0,"duration":300}' | returnValue true, and a buzz | nyx haptics module found no device: it looked for a vibrator-class device or one fixed by-path node, bluejay has an input force-feedback device (cs40l26_input) with FF_PERIODIC only. Fixed by the nyx haptics patch (fixes/05). |
| `haptics.accel` The phone really shakes (accelerometer) | auto (buzz) | qml --apptype core probes/accel-trace.qml while com.palm.vibrate/vibrate runs; tools/accel-analyze.js < trace (std of the z axis in 100 ms windows: a buzz on a desk is ~4, still ~0.03) | a burst, peak >= 0.5 and >= 8x the resting noise | before the nyx haptics force-feedback patch (fixes/05) com.palm.vibrate fails and nothing shakes |
| `haptics.evdev` Vibrate through input force feedback | auto (buzz) | python3 tools/ff_vibrate.py --ms 300  (uploads an FF_PERIODIC FF_SINE effect to /dev/input/event2 and plays it) | OK vibrated, and a buzz |  |
| `haptics.feel` Feel the buzz | manual | App: short, medium, long and a double pulse; each must be felt, and not rattle the case. |  |  |

### Audio

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `audio.server` PulseAudio running | auto | pactl info (as root: XDG_RUNTIME_DIR=/run/user/0) | pulseaudio 17 |  |
| `audio.sink` Speaker sink | auto | pactl list short sinks | sink.primary_output (module-droid-card) |  |
| `audio.source` Microphone source | auto | pactl list short sources | source.primary_input |  |
| `audio.tone` Speaker plays a tone | auto (noise) | paplay --device=pcm_output --volume=19660 tone.wav (a 1 kHz tone at 30% stream volume) | a beep |  |
| `audio.mic` Microphone hears something | auto | parecord --device=source.primary_input --channels=1 --rate=16000 x.wav ; measure RMS (silence in a quiet room is still > 60) | RMS > 60 in a normal room |  |
| `audio.hear` Speaker and microphone | manual | App: tone buttons for the speaker; record 3 s and play it back for the microphone. |  |  |

### Sensors

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `sensors.accel` Accelerometer | auto | qml --apptype core probes/sensors.qml (QtSensors over sensorfwd); or Messwerk | |a| ~ 9.8 m/s2 at rest |  |
| `sensors.gyro` Gyroscope | auto | qml --apptype core probes/sensors.qml | |w| ~ 0 at rest |  |
| `sensors.mag` Magnetometer | auto | qml --apptype core probes/sensors.qml. A person is needed to tell a calibration offset from a magnet: move the phone away from the desk, speakers and cables, then turn it in figure-8s while watching the Hardware Test > Sensors page: a good sensor keeps \|B\| at 25-65 uT in every orientation | |B| 15-120 uT away from magnets | reads far above the earth field and the HAL calls it unreliable (accuracy 0): an uncalibrated sensor with a large fixed offset, or a magnet beside the phone. See fixes/11-magnetometer |
| `sensors.proximity` Proximity | auto | qml --apptype core probes/sensors.qml; cover the top of the screen for "near" | a reading |  |
| `sensors.light` Ambient light | auto | qml --apptype core probes/sensors.qml; cover the sensor and the value drops | > 0 lx in daylight |  |
| `sensors.pressure` Barometer | auto | qml --apptype core probes/sensors.qml  (sensorfwd itself: busctl --system call com.nokia.SensorService /SensorManager local.SensorManager requestSensor sx pressuresensor $$, then start/pressure on /SensorManager/pressuresensor) | 300..1100 hPa (about 1000 at sea level, less with height) | sensorfwd has the sensor (hybris pressure adaptor, ICP10101 in the HAL) but the QtSensors sensorfw plugin had no QPressureSensor backend: needs fixes/09 (sensorfwpressuresensor + QPressureSensor=sensorfw.pressuresensor in /etc/xdg/QtProject/Sensors.conf) |
| `sensors.live` Live sensors | manual | App: accelerometer, gyroscope, magnetometer, proximity, light and orientation live. Tilt, turn and shake it; cover the top and the light sensor. |  |  |

### Camera and torch

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `camera.provider` Camera HAL provider | auto | lxc-attach -n android -- /system/bin/service list \| grep -i camera | ICameraProvider/internal/0 registered |  |
| `camera.service` Android camera service | auto | lxc-attach -n android -- /system/bin/service list \| grep media.camera | media.camera registered (the API1 shim droidmedia talks to) |  |
| `camera.droidcamsrc` gst-droid camera plugin loads | auto | GST_PLUGIN_PATH=/usr/lib/gstreamer-1.0-gated gst-inspect-1.0 droidcamsrc  (the plugin sits outside the default path; gst-droid-gate.service adds it to the systemd environment, not to a shell) | droidcamsrc, "Android HAL camera source" | the plugin is gated until the Android media services answer: systemctl status gst-droid-gate; journalctl -u gst-droid-gate |
| `camera.props` Product properties the camera HAL needs | auto | getprop ro.product.product.manufacturer; getprop ro.product.product.model  (host getprop reads the container's property area) | both set | the GSI has no /product/etc/build.prop, and Google's camera HAL builds the EXIF Make and Model from these: with them empty its snapshot path fails and a still capture never completes (the front camera always, the back one with the flash off). The bluejay adaptation sets them with deviceinfo_android_props (fixes/13) |
| `camera.still` Back camera takes a photo | auto (camera) | python3 tools/camera_still.py --camera 0 --flash off  (droidcamsrc as the Camera app uses it: viewfinder running, then start-capture; prints one JSON line; the photo is deleted again) | a JPEG of at least 2 MP and 300 KB | no image: check camera.props first (a missing ro.product.product.* hangs the capture), then that no app holds the camera open |
| `camera.front` Front camera takes a photo | auto (camera) | python3 tools/camera_still.py --camera 1 | a JPEG of at least 2 MP and 300 KB | the front camera has no flash, so before fixes/13 its capture always hung (see camera.props) |
| `camera.video` Back camera records video | auto (camera) | python3 tools/camera_video.py --camera 0 --seconds 3  (droidcamsrc in video mode, vidsrc linked to an encoded H.264 chain so Android's hardware recorder is used; start-capture, 3 s, stop-capture; the clip is deleted again) | an H.264 MP4 of about 3 s at 1920x1088 | a raw chain (droidvenc) is refused in raw preview mode; no frames at all: see camera.props and that no app holds the camera |
| `camera.video_front` Front camera records video | auto (camera) | python3 tools/camera_video.py --camera 1 --seconds 3 | an H.264 MP4 of about 3 s at 1920x1088 |  |
| `camera.web` Camera in web apps | manual | Testr > Camera (or any web app that uses getUserMedia): the picture must show. These go through com.webos.service.camera2, which has its own droid plugin (/usr/lib/camera/libhal-droid.so): getCameraList lists camera1 "Droidbackcamera" and camera2 "Droidfrontcamera". |  |  |
| `camera.capture` Take a picture | manual | Unlock the phone, open the Camera app: the viewfinder must show a live picture. Take a photo with the back camera, switch to the front camera and take another, try flash on/off, and record a short video. |  |  |
| `torch.service` Torch service sees a LED | auto | luna-send -n 1 -f luna://org.webosports.service.torch/getStatus '{}' | available true | torchd finds no LED: the flash is an LM3644 behind LWIS (no /sys/class/leds node), only the camera HAL can switch it. halium-torch-bridge does that: check `systemctl status halium-torch-bridge` and that /etc/nyx.conf has torch_path=/run/torch-bridge/switch (bluejay adaptation, fixes/06). |
| `torch.chip` Torch switches the flash chip | auto (light) | torch set on, read State in /sys/kernel/debug/lwis/flash-lm3644/dev_info (LWIS enables the device only while the HAL holds the torch), set off, read again. io_history in the same directory lists the I2C writes | Enabled while on, Disabled after | the torch request never reaches the camera HAL: see torch.service |
| `torch.light` Torch lights up | manual | App: toggle the torch; the flash LED on the back must light. |  |  |

### Wi-Fi

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `wifi.iface` wlan0 and P2P interfaces | auto | iw dev | wlan0 (managed), wlan1 (P2P-device) |  |
| `wifi.link` Associated, signal level | auto | iw dev wlan0 link | Connected, signal better than -75 dBm |  |
| `wifi.5ghz` 5 GHz channels supported | auto | iw phy \| grep "5[0-9][0-9][0-9]" | > 0 channels |  |
| `wifi.ip` IPv4 address | auto | ip -4 addr show wlan0 | a DHCP lease |  |
| `wifi.internet` Internet reachable | auto | ping -c 3 1.1.1.1 | 0% loss |  |
| `wifi.dns` DNS resolves | auto | nslookup example.com | an address |  |
| `wifi.scan` Scan sees networks | auto | iw dev wlan0 scan \| grep -c ^BSS | several access points |  |
| `wifi.webos` webOS connection manager | auto | luna-send -n 1 -f luna://com.webos.service.connectionmanager/getStatus '{}' | wifi.state connected | errorCode 4 "Connman service unavailable" while webos-connman-adapter restart-loops (see sys.restart_loops) |
| `wifi.p2p` Wi-Fi Direct device | auto | iw dev | a P2P-device interface |  |

### Bluetooth

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `bt.controller` hci0 up | auto | hciconfig -a | UP RUNNING (virtual bus via bluebinder) |  |
| `bt.powered` Controller powered | auto | bluetoothctl show | Powered: yes |  |
| `bt.services` bluebinder and bluetooth services | auto | systemctl is-active bluebinder bluetooth | all active | bluebinder waits for init.svc.*bluetooth; the vendor service is bcmbtlinux (needs the two seds of meta-webos-ports 78cc2839b) |
| `bt.scan` Scan finds devices | auto | bluetoothctl --timeout 6 scan on | one or more devices (needs something discoverable nearby) |  |

### NFC

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `nfc.status` NFC controller up | auto | luna-send -n 1 -f luna://com.webos.service.nfc/getStatus '{}' | available, powered |  |
| `nfc.hal` Android NFC HAL | auto | lxc-attach -n android -- /system/bin/service list \| grep nfc | INfc/default registered |  |
| `nfc.tag` Read a tag | manual | Hold an NFC tag to the back of the phone, then: luna-send -n 1 -f luna://com.webos.service.nfc/getTagInfo '{}' |  |  |

### Cellular

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `cell.slots` Radio slots registered | auto | journalctl -b -t ofono-binder-wait.sh | all slots registered: slot1 slot2 | with the container in its own network namespace rild_exynos cannot find rmnet0 ("RIL RESET by RilApplication Init Fail") and no slot registers; the script gives up after 30 s. Fix: lxc.namespace.keep = ipc user net (mount-android.sh, see fixes/02-container-host-netns) |
| `cell.ofono` ofono sees a modem | auto | busctl --system call org.ofono / org.ofono.Manager GetModems | at least /ril_0 | no radio slot, so ofono-binder-plugin has no modem |
| `cell.modem` Modems powered | auto | busctl --system call org.ofono /ril_0 org.ofono.Modem GetProperties  (never print the Serial: it is the IMEI); /ril_1 is the second slot (the eSIM on a Pixel 6a) | both modems powered=true online=true |  |
| `cell.sim` SIM present | auto | busctl --system call org.ofono /ril_0 org.ofono.SimManager GetProperties  (Present only: the rest is the IMSI and ICCID), then /ril_1 | a SIM in slot /ril_0 or /ril_1 | no SIM in the phone: everything up to the SIM is covered by cell.radio, cell.baseband, cell.telephony and cell.provision |
| `cell.radio` Radio daemons running | auto | lxc-attach -n android -- /system/bin/ps -A \| grep -E "rild\|cbd\|modem\|radioext" | rild_exynos, cbd, shared_modem_platform, vendor.google.radioext all running | the vendor RIL needs the host network namespace (fixes/02); see cell.slots |
| `cell.baseband` Baseband firmware answers | auto | busctl --system call org.ofono /ril_0 org.ofono.Modem GetProperties  (Revision is the modem firmware version, not an identifier of the phone) | a firmware revision such as g5123b-145971-251030-B-14356419 |  |
| `cell.telephony` webOS telephony service answers | auto | luna-send -n 1 -f luna://com.webos.service.telephony/powerQuery '{}' and simStatusQuery (the methods are ...Query, not get...) | power on; SIM status siminvalid without a SIM, otherwise ready or a PIN state |  |
| `cell.provision` APN data in place for mobile data | auto | ls -la /usr/share/ofono/provision.db /usr/share/mobile-broadband-provider-info/; grep AutoSelectDataSim /etc/ofono/main.conf  (ofono provisions the default APN from the SIM's MCC/MNC; connman has the ofono plugin built in) | ok | without the provisioning database ofono creates no internet context and mobile data cannot come up by itself |
| `cell.network` Registered on a network | auto | busctl --system call org.ofono /ril_0 org.ofono.NetworkRegistration GetProperties  (the slot that has the SIM) | registered (home) or roaming; the technology (lte, umts, gsm) and the operator name follow | written before a SIM was available: check the first real run |
| `cell.signal` Signal bars | auto | luna-send -n 1 -f luna://com.webos.service.telephony/signalStrengthQuery '{}' | 1 or more bars with a SIM |  |
| `cell.data` Mobile data attached | auto | busctl --system call org.ofono /ril_0 org.ofono.ConnectionManager GetProperties; connman Technologies (the cellular technology appears once a modem has a SIM) | attached=true; connman lists a cellular technology (connected=true once the data context is up) | written before a SIM was available: the first run on a real SIM may need the expectation adjusted |
| `cell.call` Voice call and SMS | manual | Needs a SIM (Testr > Telephony shows the telephony state). Never run it from a script: it costs money and reaches real people. Expect carrier limits: the modem is IRadio 1.4 (gsm, umts, lte; no 5G), and there is no IMS stack in this container (RIL says "VoLTE Available=0"), so voice and SMS work only where the carrier still offers 2G/3G or circuit-switched fallback; data over LTE does not need it. |  |  |

### Location (GNSS)

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `gnss.hal` Android GNSS HAL | auto | lxc-attach -n android -- /system/bin/service list \| grep gnss | IGnss/default (AIDL) registered |  |
| `gnss.nyx` webOS location binds the HAL | auto | journalctl -b \| grep -E "NYXGPS_NO_HAL\|Using GNSS HAL" \| tail -1   (the location service logs one of them each time it starts; any call starts it) | NYXGPS_HAL_FOUND Using GNSS HAL android.hardware.gnss.IGnss/default (AIDL v3) | NYXGPS_NO_HAL: nyx-modules-hybris had only a HIDL GNSS client and the Android 16 vendor offers only the AIDL IGnss: needs fixes/10 (gnss_aidl.c in nyxGpsMain.module) |
| `gnss.engine` GNSS engine delivers satellites and NMEA | auto (gps) | luna://com.webos.service.location: setState {Handler:gps,state:true}, subscribe getGpsSatelliteData and getNmeaData for 20 s, put the handler back as it was. Handler is capitalised; getState/setState/getLocationUpdates all take it | NMEA flowing (>= 5 sentences) and at least one satellite | no NMEA: the location service has no GNSS binding, see gnss.nyx |
| `gnss.fix` Position fix | manual | Outdoors with a clear sky: Messwerk > GNSS Satellites, Testr > Geolocation, or luna-send -i -f luna://com.webos.service.location/getLocationUpdates '{"subscribe":true,"Handler":"gps"}' (after setState Handler gps true; turn it off again after). A first fix can take minutes without assistance data. |  |  |

### USB

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `usb.udc` USB device controller | auto | cat /sys/class/udc/*/state | configured while a host is attached |  |
| `usb.typec` Type-C port | auto | cat /sys/class/typec/port0/{data_role,power_role} | roles are shown as "host [device]" |  |
| `usb.pdm` Peripheral manager | auto | luna-send -n 1 -f luna://com.webos.service.pdm/getAttachedNonStorageDeviceList '{"subscribe":false}' | a device list and powerStatus normal (returnValue is false even when it works) |  |
| `usb.otg` USB host (OTG) device | manual | Plug a USB-C OTG adapter with a keyboard or flash drive; it must show up in the peripheral manager. |  |  |

### Battery, thermal, power

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `battery.sysfs` Fuel gauge | auto | cat /sys/class/power_supply/battery/{capacity,status,health} | 1-100 |  |
| `battery.luna` webOS battery service | auto | luna-send -n 1 -f luna://com.webos.service.battery/com/palm/power/batteryStatusQuery '{}' | percent, health good |  |
| `battery.capacity` Battery wear | auto | batteryStatusQuery: capacity_full_mAh / capacity_design_mAh | >= 80% of design |  |
| `battery.temp` Battery temperature | auto | batteryStatusQuery: temperature_C | 0-40 C |  |
| `charger.usb` Charger detection | info | luna-send -n 1 -f luna://com.webos.service.battery/com/palm/power/chargerStatusQuery '{}' | USBConnected true with a cable |  |
| `thermal.zones` Thermal zones in range | auto | for z in /sys/class/thermal/thermal_zone*; do echo $(cat $z/type) $(cat $z/temp); done | hottest zone < 45 C idle |  |
| `pm.governor` CPU governor | auto | cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor | sched_pixel |  |
| `pm.sleepd` sleepd suspends on charger | info | grep suspend_with_charger /etc/default/sleepd.conf | false = never suspends while a USB cable is attached (so a bench phone never sleeps) |  |
| `pm.wakelocks` No stale wake locks | auto | cat /sys/power/wake_lock | empty; luneos-adb alone is normal while USB debugging is on | the adb service wrapper takes the wake lock "luneos-adb", so a phone with adb enabled never suspends |
| `pm.suspend` Suspend and resume (RTC wake) | auto (suspend) | turn the display off first (the touch driver refuses to suspend while the screen is on), then: echo +15 > /sys/class/rtc/rtc0/wakealarm; echo mem > /sys/power/state; grep success /sys/kernel/debug/suspend_stats | success counter goes up; the phone is back within ~15 s (adb drops for a moment) | fts_pm_suspend returns -EBUSY while the screen is on; a wake IRQ from the modem mailbox/PMIC can cut a suspend short |

### Security (Trusty)

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `sec.keymint` KeyMint (default + StrongBox) | auto | lxc-attach -n android -- /system/bin/service list \| grep -i keymint | both registered |  |
| `sec.gatekeeper` Gatekeeper and Weaver | auto | lxc-attach -n android -- /system/bin/service list \| grep -iE "gatekeeper\|weaver" | both registered |  |
| `sec.tdp` Trusty persist storage (tdp) readable | auto | grep -E "load block\|mac mismatch" /dev/trusty-log0 (a snapshot of the Trusty log ring; logcat rotates it out); ls -l /mnt/vendor/persist/ss/0 | no block errors | tdp super block lives in RPMB (v2, root block 1810) but persist/ss/0 does not match it; Trusty never auto-clears tdp. See memory bluejay-google-udfps-calibration-tool |

### Fingerprint

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `fp.hal` Goodix HAL running | auto | lxc-attach -n android -- getprop init.svc.vendor.fingerprint-goodix | running |  |
| `fp.biomd` biomd sees the sensor | auto | busctl --system get-property io.FuriOS.Biomd /io/FuriOS/Biomd/Fingerprint io.FuriOS.Biomd.Fingerprint HardwareAvailable | b true |  |
| `fp.service` webOS fingerprint service | auto | luna-send -n 1 -f luna://com.webos.service.fingerprint/getStatus '{}' | available true |  |
| `fp.mfg_data` Factory calibration in mfg_data | auto | dd if=/dev/sdd bs=1 skip=32768 count=4 \| hexdump -C  (magic 11 ca 11 ca; busybox od has no -A/-t). Install it with Google's: fastboot stage <id>.signed.cal; fastboot oem udfps update-cal | 11 ca 11 ca | empty until Google's udfps calibration was installed (2026-11-23) |
| `fp.calibration` Sensor calibration usable | auto | lxc-attach -n android -- getprop vendor.fingerprint.init.error | empty | GF_ERROR_CALIBRATION_NOT_READY: the TA cannot store its calibration objects because Trusty tdp is unusable (sec.tdp) |
| `fp.enroll` Enroll a finger | manual | Settings > Fingerprint, or busctl --system call io.FuriOS.Biomd /io/FuriOS/Biomd/Fingerprint io.FuriOS.Biomd.Fingerprint Enroll s right-index-finger |  |  |

### webOS software

| Test | Kind | How it is tested | Expect | Known |
|---|---|---|---|---|
| `sw.compositor` Compositor running | auto | systemctl status surface-manager-daemon | active | on some boots the first start hangs 90 s in hwcomposer open and systemd restarts it (UI appears at ~2 min) |
| `sw.luna_services` Core Luna services on the bus | auto | ls-monitor -l | all listed |  |
| `sw.waydroid` Waydroid container service | auto | systemctl is-active waydroid-container; waydroid status | service active (the session starts when an Android app is opened: STOPPED is normal when idle) | waydroid-net.sh failed on the missing CHECKSUM iptables target (fixed with "\|\| true", meta-webos-ports 3807a1ded) |
| `sw.testr` Web API tests (Testr) | manual | Testr is the webOS web-runtime test app (Enyo): HTML5 audio, telephony info, windowing, PalmBus subscriptions, notifications and the vibrate named effect, geolocation, camera, file APIs, responsive images, web components. All by eye, no pass/fail. Use it for the web side; this suite covers the hardware. |  |  |
| `sw.apps` Applications installed | info | ls /usr/palm/applications \| wc -l | > 10 |  |
<!-- catalog:end -->

## 4. Findings and recipes

### 4.1 webos-connman-adapter restart loop (fixed live)
`sys.restart_loops`, `wifi.webos`. `/lib/systemd/system/scripts/webos-connman-adapter.sh` ends with `modprobe cdc_ether`.
The module is in `/vendor_dlkm/lib/modules`, modprobe looks in `/lib/modules/6.1.172` and exits 1, so the unit failed and
restarted every 5 s (793 restarts in 70 minutes). While it looped, `luna://com.webos.service.connectionmanager/getStatus`
answered `errorCode 4 "Connman service unavailable"`. Fix: `/sbin/modprobe cdc_ether || true`. Backup
`/var/lib/luneos-fixup-backup/webos-connman-adapter.sh.orig`. Not yet in a recipe.

### 4.2 The Android container needs the host network namespace (fixed live)
Symptoms: no modem in ofono, `ofono-binder-wait: giving up after 30 s; still missing: slot1`, rild logging
`RIL RESET by RilApplication Init Fail` every two seconds, Goodix HAL `sendmsg failed ... Connection refused`.
Cause: LXC clones an empty network namespace unless `net` is in `lxc.namespace.keep`; `rild_exynos` cannot find `rmnet0`
and the Goodix HAL's netlink socket (protocol 25) exists only in `init_net`. Herrie's `mount-android.sh` adds `net` for
Qualcomm (netmgrd, QRTR+rmt_storage) and MediaTek vendors, **not for Samsung LSI / Tensor**.
Fix: `lxc.namespace.keep = ipc user net` (live in `/var/lib/lxc/android/config`) and a Samsung LSI branch in
`mount-android.sh` (`fixes/02-container-host-netns`, against Herrie's current script; our own meta-smartphone
checkout is older and has no keep_net block at all). Result: ofono `/ril_0`, slots `slot1 slot2`, no netlink error, boot 77 -> 29 s.
Verify: `luneos-hwtest run cellular`, `grep keep /var/lib/lxc/android/config`.

### 4.3 Haptics (fixed live; fixes/05)
`haptics.*`. The cs40l26 is an input force-feedback device (`/dev/input/event2`, `B: FF=` shows FF_PERIODIC, FF_SINE, FF_CUSTOM,
FF_GAIN, no FF_RUMBLE) and nyx's haptics module only knew vibrator-class devices. The patched module drives it: `com.palm.vibrate`
works. **Proof that the phone really shakes:** `haptics.accel` records the accelerometer (QtSensors, ~440 Hz) while the vibrate
service runs and compares the spread of the z axis in 100 ms windows (a buzz on a desk is ~4, at rest ~0.03).
`tools/ff_vibrate.py` (uploads an FF_SINE effect with `EVIOCSFF`) is the direct route; the kernel logs `cs40l26 8-0043: Applying delay`.
Do not write `FF_GAIN 0xFFFF` (the driver reads percent, "Gain value 65535 % out of bounds").

### 4.4 Power and suspend
* `echo mem > /sys/power/state` works (`/sys/kernel/debug/suspend_stats`). Display **off first**: with the screen on,
  `fts_pm_suspend` returns -EBUSY ("touch bus is in use", bus_refmask 0x1).
* Test: `luneos-hwtest run pm.suspend` (risky): display off, `echo +15 > /sys/class/rtc/rtc0/wakealarm`, `echo mem > /sys/power/state`.
  adb drops for a few seconds. One wake came after 6 s from a PMIC/modem-mailbox interrupt, not the alarm.
* A bench phone never suspends on its own, three reasons: `/etc/default/sleepd.conf` has `suspend_with_charger = false`
  (a USB cable counts as a charger), the adb wrapper holds the wake lock `luneos-adb` (`cat /sys/power/wake_lock`), and the
  touch driver refuses while the screen is on. Overnight on USB the battery fell 89 -> 34 % in 13 h (~4 %/h).
* A real battery test: unplug, turn adb off, leave the screen off for 30 minutes, plug in, compare `suspend_stats` and the battery percent.

### 4.5 Sensors
`qml --apptype core probes/sensors.qml` (needs `QT_QPA_PLATFORM=offscreen`) starts every QtSensors type and prints one line each.
sensorfwd uses the hybris adaptors. **Barometer (fixed live, fixes/09):** sensorfwd always served `pressuresensor`; the QtSensors
plugin lacked a `QPressureSensor` backend. Straight from the daemon, without Qt:
`busctl --system call com.nokia.SensorService /SensorManager local.SensorManager requestSensor sx pressuresensor $$` (returns a session
id), `... /SensorManager/pressuresensor local.PressureSensor start i <id>`, then `... pressure` returns `(tu) <time> <pascals>`;
release with `releaseSensor six pressuresensor <id> $$`. **Magnetometer (open, fixes/11):** ~170 uT, steady, HAL accuracy 0
(unreliable): an offset or a magnet, a person has to move the phone to tell. Messwerk and the app's live page show the same values.

### 4.6 Torch (fixed live, fixes/06)
`/sys/class/leds` is empty: the flash is `lwis-flash-lm3644` (`/dev/lwis-flash-lm3644`, ioctl only). `halium-torch-bridge` turns
writes to `/run/torch-bridge/switch` into `ICameraDevice.setTorchMode()` over gbinder, and nyx's torch module drives that plain file as
an on/off switch (the bluejay adaptation sets `deviceinfo_torch_sysfs_path`). **Objective check without looking at the LED:** the
chip's own state: `cat /sys/kernel/debug/lwis/flash-lm3644/dev_info` says `State: Enabled` while the HAL holds the torch and
`Disabled` after, and `io_history` in the same directory lists the I2C writes (torch brightness registers, then the enable register).
`luneos-hwtest run torch.service,torch.chip` does exactly that; `torch.light` is the human confirmation (passed).

### 4.6b Camera (works, one property fixed; fixes/13)
The path is Camera app, `LuneOS.Camera` (`DroidCameraFactory`), Qt Multimedia, `droidcamsrc` (gst-droid), droidmedia (the Android-side
`libdroidmedia.so` in Herrie's image), the Android `media.camera` service, Google's HAL. `droidcamsrc` lives in
`/usr/lib/gstreamer-1.0-gated`, which `gst-droid-gate.service` puts on `GST_PLUGIN_PATH` for *services only*: in a shell run
`GST_PLUGIN_PATH=/usr/lib/gstreamer-1.0-gated GST_REGISTRY=/var/cache/xdg/gstreamer-1.0/registry-droid.bin gst-inspect-1.0 droidcamsrc`.
`tools/camera_still.py --camera 0|1 [--flash off] [--image-mode zsl]` takes a photo the way the app does (viewfinder running, then
`start-capture`); `tools/camera_video.py --camera 0|1 --seconds 3` records through Android's hardware recorder (the video pad must be linked
to an *encoded* H.264 chain, and `start-capture`/`stop-capture` emitted). Close the Camera app first: a camera has one client.
**The defect that was fixed:** the front camera, and the back one with the flash off, never finished a still: Google's HAL builds the JPEG's
EXIF Make/Model from `ro.product.product.manufacturer`/`.model`, which the Android 16 image leaves empty
(`Timed out waiting for shutter notification` in `logcat`, `CompressJpeg failed ... PropertyProxy ... ro.product.product.manufacturer` from
`Lyric`). `deviceinfo_android_props` in the bluejay adaptation sets them before Android's services start; `camera.props` checks them.
How it was found, reusable for any HAL hang: capture the full `lxc-attach -n android -- /system/bin/logcat -d -v threadtime` of a working and a
failing run, strip timestamps and numbers, `sort -u`, and `comm` the two on the host (busybox has no `comm`).
`com.webos.service.camera2` (web apps) has its own plugin `/usr/lib/camera/libhal-droid.so` and lists `camera1`/`camera2`; test it with
`camera.web` (Testr > Camera) by hand.

### 4.7 GNSS (fixed live, fixes/10)
The vendor offers only the AIDL `android.hardware.gnss.IGnss/default` (version 3, a Broadcom BCM4776); the nyx gps module was HIDL only
(`NYXGPS_NO_HAL`). `nyxGpsMain.module` now has an AIDL backend. **Tests:** `gnss.nyx` (the location service logs
`Using GNSS HAL ... (AIDL v3)`), `gnss.engine` (risk `gps`: turns the gps handler on for 20 s and counts NMEA sentences and satellites,
then restores it), `gnss.fix` (manual, outdoors). By hand: `luna-send -n 1 -f luna://com.webos.service.location/setState
'{"Handler":"gps","state":true}'` (the key is `Handler`, capital H; without it the service answers "Location source is off"), then
`luna-send -i -f luna://com.webos.service.location/getGpsSatelliteData '{"subscribe":true}'` and `.../getNmeaData`; switch the handler
off again afterwards (do not leave `luna-send -i` running). Below the service, `gnss-probe run 45` (`~/LuneOS/bluejay/gnss-probe`) talks
to the HAL directly over gbinder and prints a summary (no coordinates). Indoors expect satellites and NMEA but no fix.

### 4.8 Cellular without a SIM (fixes/14)
`luneos-hwtest run cellular` passes everything that does not need a SIM: baseband revision (`cell.baseband`), the RIL daemons in the container
(`cell.radio`), both ofono modems powered (`cell.modem`), webOS telephony (`cell.telephony`: the methods are `powerQuery`, `simStatusQuery`,
`simListQuery`, `networkStatusQuery`, `signalStrengthQuery`) and the APN data (`cell.provision`). `cell.sim` warns "no SIM", and
`cell.network`, `cell.signal` and `cell.data` skip until a SIM is present in `/ril_0` or `/ril_1`. Without a SIM the radio log still shows the modem
on LTE in limited service: `lxc-attach -n android -- /system/bin/logcat -b radio -d | grep -E "OnServiceStateChanged|IMS_SUPPORT"`
(`RadioTech=14`, `Emergency Call Available=1`, `VoLTE Available=0`). Limits to know before the first SIM (IRadio 1.4, no IMS stack, so voice and
SMS depend on the carrier still offering 2G/3G or fallback) and the first-SIM checklist are in `fixes/14-cellular-sim-readiness/README.md`.
Never print `Modem.Serial` (IMEI), `SubscriberIdentity` (IMSI) or `CardIdentifier` (ICCID): the tests read `Present`, `Powered`, `Online`,
`Status`, `Technology`, `Name`, `Attached` and the baseband revision only. Voice call and SMS are never scripted.

### 4.9 Fingerprint and Google's calibration installer
Status: the Goodix HAL runs, biomd and the webOS service see the sensor, enrollment stops at `GF_ERROR_CALIBRATION_NOT_READY`
because the TA cannot store its calibration objects in Trusty **tdp**.

Google's repair page (`pixelrepair.withgoogle.com/udfps`) is a WebUSB front end for plain fastboot commands. Reproducible by hand:

```
adb shell 'sync; reboot bootloader'
fastboot oem udfps get-cal-url-chip      # (bootloader) https://storage.googleapis.com/hardware-mfg-data-ext-sacal/<id>.signed.cal
fastboot oem udfps get-cal-url           # the unique file, the one the page uses first
curl -fsS -o cal.signed.cal <that url>   # 595,524 bytes, uploaded by Google at manufacture (2022-08-27)
fastboot stage cal.signed.cal
fastboot oem udfps update-cal            # (bootloader) signature validation:passed
fastboot reboot
```

It validates the signature against the display serial and writes the blob raw to the `mfg_data` partition (LUN sdd, offset 0x8000).
Check with `luneos-hwtest run fp.mfg_data` (magic `11 ca 11 ca`). The HAL (`libgf_hal.so`, `DataSynchronizer::injectMtCali`)
reads `/dev/block/by-name/mfg_data` at start and injects it into the TA; the TA must then store `LHBM_gf_cali_0.so` & co. in tdp.
On this phone that store is unusable, so `[injectData] err=GF_ERROR_OPEN_SECURE_OBJECT_FAILED` and `fp.calibration` still fails.

Why tdp cannot be repaired from here (Trusty `app/storage` source): `td` and `tdp` keep their two super blocks in RPMB and
the data blocks in a file. `td` is cleared when its file is empty (`FS_INIT_FLAGS_DO_CLEAR`); **`tdp` is initialised with no flags**,
so an empty or mismatching `/mnt/vendor/persist/ss/0` is never auto-cleared, the RPMB super block (v2, root block 1810) stays
authoritative, and every access logs `load block 1810 failed, no data` (empty file) or `mac mismatch` (the Sep 11 file).
Rewriting RPMB needs the RPMB key (secure world only). Real fixes: a persist `ss/0` that matches RPMB, or a Google/factory re-provision.
`sec.tdp` shows the state: `grep -E "load block|mac mismatch" /dev/trusty-log0`.
Backups taken before and after the install: `~/LuneOS/bluejay-device-backup/{pre-udfps-20261122,post-udfps-20261123}/`.

### 4.10 Display and screenshots
`luna-send -n 1 luna://com.palm.display/control/setState '{"state":"off"}'` (and `"on"`); `bl_power` 4 = off, 0 = on;
a state change needs ~2 s. Screenshot: `luna-send -n 1 -f luna://com.webos.surfacemanager/captureCompositorOutput
'{"output":"/userdata/shot.bmp","format":"BMP"}'` writes a 1080x2400 **BMP** (7.7 MB) despite any `.png` name; never to `/tmp`
(tmpfs). Convert on the host with ImageMagick: `convert shot.bmp -resize 540x shot.png`.

### 4.11 Testr and Messwerk: what they cover, and why this suite exists
* **Testr** (`org.webosports.app.testr`, Enyo) is the webOS *web-runtime* test app: HTML5 audio (MP3/WAV), telephony info,
  windowing, PalmBus subscriptions, notifications (banner, dashboard, system popups, sound classes, and the named vibrate effect
  "should perceptibly vibrate the device"), geolocation, camera, file APIs, responsive images, web components/custom elements.
  Everything is judged by eye, there is no pass/fail and no summary, and nothing tests the display, touch, sensors, battery,
  radios, storage or security. It is the right tool for the web side, so the suite links to it: the camera, position and call
  pages offer "Open Testr", and `sw.testr` is a manual test for it.
* **Messwerk** (`org.webosports.app.messwerk`, QML) shows live sensors (position, GNSS satellites, rotation, accelerometer, gyroscope,
  magnetometer, light and proximity, pressure) and is the quickest second opinion on a sensor.
* **System Monitor** (`org.webosports.app.sysmonitor`) shows CPU, memory, storage, battery and temperatures live.
* The Hardware Test app is QML in the LuneOS Forms look (the look of Settings, System Monitor and Messwerk): `AppWindow`,
  `AppPage`, `GroupBox` with `ListDelegateSeparator` rows, `FormGroup`, `StatusNotice`, the LuneOS-style `Button` colour roles
  (`LuneOSButton.affirmativeColor`, `negativeColor`, `secondaryColor`) and `appinfo.json` `"useLuneOSStyle": true`. Enyo was not
  chosen: it would give the older dark Onyx look of Testr, a second toolchain, a Chromium process per app, and no direct
  QtSensors, multitouch or canvas.

## 5. Adding a test

Edit `catalog/tests.js`: an entry with `id`, `group`, `title`, `kind`, a `run` (`shell`, `luna` or `probe`) and an `expect`
(`regex`, `notRegex`, `empty`, `num: {re, min, max, warnMin, warnMax, unit}`, `json: [{path, eq, min, max, show}]`), or an
`evaluate(out)` function for anything data cannot say. Add `known:` for a defect that is understood, `risk:` if it blanks the
screen, buzzes, makes noise or suspends. Keep the shell busybox-clean. Then `node engine/cli.js doc` regenerates section 3,
`./install.sh` pushes it, `luneos-hwtest run <id>` runs it. Manual tests with their own page need a case in `main.qml`'s `openTest()`.
