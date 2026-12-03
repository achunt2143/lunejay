# 10 GNSS: an AIDL IGnss backend for the nyx GPS module

**State (2026-11-23):** live on the phone and verified through the real location service. Patches written; the recipe with the
patch is built by bitbake (`nyx-modules-hybris_0.1.0-2+git0+d01ea62554-r18`). **A position fix outdoors is confirmed by the user (2026-11-23)**, so the location callback and its parser work end to end;
`gnss.fix` is recorded as passed.

## Problem

`journalctl -b`: `NYXGPS_NO_HAL No android.hardware.gnss service found on /dev/hwbinder`, then `location: failed to initialize
nyx gps module: error = 6`. `nyx-modules-hybris` (`src/gps/gnss_binder.c`, Herrie's) is a HIDL client. The Android 16 vendor has
no HIDL GNSS service (`lshal` shows only a `gnss@2.1` passthrough library); it serves the AIDL
`android.hardware.gnss.IGnss/default`, on `/dev/binder`.

## What the HAL speaks (verified)

`~/LuneOS/bluejay/gnss-probe/gnss-probe` (gbinder, built like camera-probe; `./build.sh`, `adb push`, `gnss-probe version|run N`):

* IGnss **version 3**, hash `747fa8b8b4bb55d21f2c42446dd1b31de1dfbeaa`, which is exactly the `.hash` of the frozen
  `aidl_api/android.hardware.gnss/3/` in the public tree (LineageOS `android_hardware_interfaces`, lineage-21.0), so the method
  order and parcelable layouts used come from the right snapshot. IGnss has 26 methods (setCallback 1, close 2, start 14, stop 15,
  injectTime 16, injectLocation 17, deleteAidingData 19, setPositionMode 20, startSvStatus 23 ... stopNmea 26);
  IGnssCallback has 11 (none oneway).
* A 45 s run: `setCallback`, `setPositionMode`, `startSvStatus`, `startNmea`, `start` all ok; callbacks parsed correctly:
  capabilities `0xa6c7`, system info `Broadcom, BCM4776, GLL ver. 154.20.24`, 12 signal types, SV status with real satellites (GPS
  and GLONASS, up to 3 seen indoors, best C/N0 31 dB-Hz), 1711 NMEA sentences, engine-on/off status; the HAL asked twice for the
  time and once for a location (the framework normally answers); `stop`/`close` clean. Version 3 makes SV status and NMEA
  opt-in, hence the two start calls.
* `gnssLocationCb` parsing is coded but unexercised (needs a fix: take the phone outside, `gnss-probe run 120`, look for
  `[cb] LOCATION`; the probe prints accuracy only, never coordinates).

## The backend

`gnss_aidl.c/.h` (new, ~480 lines): second implementation of the seam in `gnss_binder.h`. `gnss_binder_init()` tries the HIDL
service first (unchanged) and falls back to AIDL; while AIDL is bound `gnss_binder_start/stop/set_position_mode/inject_time/
inject_location/delete_aiding_data/provider_name/cleanup` are handed to it. Binds the service, registers a VINTF-stable local
`IGnssCallback`, reads the interface version, starts SV status and NMEA on v3+, translates callbacks (version-1 `GnssSvInfo` is
told by being 4 bytes shorter) and keeps the HIDL numeric values across the seam. Assistance extensions (AGnss, Ril, Psds, ...) are
not carried over: each `gnss_binder_*_available()` tests a HIDL client that stays NULL, so nyx reports them as not implemented. A
cold start is slower without assistance data.

Files here: `0001-gps-add-an-AIDL-IGnss-backend-for-vendors-without-th.patch` (`git am` against nyx-modules-hybris `d01ea62`),
plus the two new files. Built with `fixes/tools/oe-build.sh nyx-modules-hybris <src> <build>` (result: `nyxGpsMain.module`).

## Deployed and verified on the phone (2026-11-23)

`nyxGpsMain.module` replaced atomically (original in `/var/lib/luneos-fixup-backup/nyxGpsMain.module.orig`), `/usr/bin/location`
killed so the hub restarted it:

* journal: `NYXGPS_HAL_FOUND Using GNSS HAL android.hardware.gnss.IGnss/default (AIDL v3)`, then `GNSS engine: Broadcom, BCM4776, GLL ver.
  154.20.24 625212 (hardware year 2020)`; no new `NYXGPS_NO_HAL`.
* The location service's own API (the handler key is `Handler`, capital H): with `setState {Handler:gps,state:true}`, a 45 s run gave 42
  `getGpsSatelliteData` replies (PRN 27 at ~40 dB-Hz, no ephemeris yet) and 1682 `getNmeaData` replies; the journal shows engine on,
  session begin/end, and `succeeded to stop gps engine` once the subscribers left. The GPS handler was put back to off afterwards.
* `luneos-hwtest run gnss.hal,gnss.nyx` passes; `gnss.engine` (risk `gps`: switches the handler on for 20 s and restores it) is the
  automatic version of the run above.
* Without that, the service answers `Location source is off` (errorCode 5): that is the Location Services setting, not a fault.

## Layer patches

`0001` is the nyx-modules-hybris source patch (`git am` against `d01ea62`); `0002` carries it in the recipe (`SRC_URI` + `PR` r17 -> r18),
checked with `git apply --check` against the layer.

## To do

1. Outdoors for a real fix: `gnss.fix` (manual), and watch `[cb] LOCATION` / `getLocationUpdates` to exercise the location parser.
   A first fix can take minutes: assistance data (A-GPS/PSDS) is not wired (extensions report unavailable).
3. Upstream check later: `webOS-ports/nyx-modules-hybris` (Herrie's) has no AIDL path as of `d01ea62`.
