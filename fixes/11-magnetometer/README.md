# 11 Magnetometer reads far above the earth field

**State (2026-11-23): RESOLVED, nothing to fix.** After the phone was moved away from the desk and turned about, `sensors.mag` reads
|B| = 48 uT (x, y, z = -25, -12, -40) with calibration 67%, and a second sample (30, 4, -25) uT at 100%: the HAL's own calibration works and
converges once the phone moves. The ~170 uT of the earlier readings was the uncalibrated start-up state (or a magnet on the bench);
the candidate `needs_calibration` / axis changes below were never needed and were never applied. Kept for reference.

## Observation

`luneos-hwtest run sensors.mag` warns. Five samples a second apart through QtSensors (`probes/sensors.qml`): about
**(-166, -43, -1) uT, |B| ~ 170 uT** (an earlier run said 190-225 uT), steady to within 1 uT, calibration level 0. The earth field is
25-65 uT with a large vertical component (a phone lying flat should show z of roughly -40 uT or +40 uT depending on hemisphere);
here z is ~0 and x is huge.

## What was checked

| Hop | Result |
|---|---|
| Android sensors HAL | status field is 0 = `SENSOR_STATUS_UNRELIABLE` (this is where "calibration level 0" comes from; the QtSensors plugin divides it by 3) |
| sensorfw hybris adaptor | converts uT to nT (`* 1000`) correctly; reads the calibrated vector `data.u.vec3`; the "uncalibrated" vector is not read separately (the binder build sets rx/ry/rz to the same values) |
| QtSensors plugin | nT * 1e-9 -> T, correct |
| `/etc/sensorfw/sensord-hybris.conf` | upstream sensorfw defaults for every hybris device: `[magnetometer] transformation_matrix = "-1,0,0,0,1,0,0,0,1"` (x mirrored), `scale_coefficient = 1`, `needs_calibration = 0` |
| Android `dumpsys sensorservice` | empty: Halium runs only the HAL services, no `system_server`, so Android's own idea of the reading is not available |

So the number is the HAL's own, unreliable-flagged. Two causes fit and software cannot tell them apart: (a) a large fixed offset (hard
iron) on an uncalibrated sensor: the Pixel's calibration lives in the Android sensor stack and has never run here; (b) a magnet beside
the phone (speakers, a magnetic stand) - the phone has been on a bench next to other hardware.

## What to do (needs a person)

1. Hold the phone away from the desk and speakers, open Hardware Test > Sensors (live x y z in uT), and check |B|.
2. Turn it through all orientations (figure-8s) for 30 s. A healthy sensor keeps |B| near 25-65 uT whatever the orientation; an
   offset sensor swings between |offset| - 50 and |offset| + 50 uT.
3. Compass: point the top edge at a known direction and compare the Compass heading (`QCompass`, sensorfw `compasssensor`). The x
   mirror in the upstream matrix is untested on this device; if the heading is mirrored, the matrix is wrong for a Pixel (the Android HAL
   already reports in Android's x-right, y-up, z-out axes).

## Candidate fixes (not applied)

* Offset: set `needs_calibration = 1` for the magnetometer (sensorfw then runs its own `magcalibrationchain`, which fits the offset
  while the phone is turned; `calibration_rate` and `calibration_timeout` are in the commented block of `sensord-hybris.conf`). As a
  device-specific drop-in it would go in the bluejay adaptation as `sparse/etc/sensorfw/sensord.conf.d/30-bluejay.conf` (the adaptation
  sparse tree is bind-mounted at boot), not in the shared upstream file. Try it live first: drop the file in `/etc/sensorfw/sensord.conf.d/`, restart
  `sensorfwd` (the compositor's orientation follows it: expect a blip), repeat step 2.
* Axes: if step 3 shows a mirrored heading, the same drop-in carries `transformation_matrix = "1,0,0,0,1,0,0,0,1"` for `[magnetometer]`.
* Nothing to fix if step 1 brings |B| into range: it was a magnet.

## Test

`sensors.mag` (now prints x, y, z and the calibration percentage; warns outside 15-120 uT) and the manual `sensors.live`.
