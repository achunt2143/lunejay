# 13 Camera: works through gst-droid and droidmedia; one missing property fixed

**State (2026-11-23):** working and verified from a cold boot: photos and video on both cameras, from the command line (tools below)
and through the same pipeline the Camera app builds. The one fix is a line in the bluejay adaptation. The Camera app's own UI is the
user's to confirm (`camera.capture`); web apps through `camera2` are untested (`camera.web`).

This replaces the earlier plan (a hand-written gbinder bridge to the camera HAL, `camera-probe/`). It turned out not to be needed.

## How the camera reaches webOS (the path that was already there)

```
Camera app (QML) ── LuneOS.Camera: DroidCameraFactory ── Qt Multimedia (GStreamer) ── droidcamsrc (gst-droid)
      ── droidmedia (the Android-side libdroidmedia.so, built into Herrie's Android 16 image, loaded through libhybris)
      ── Android camera service (media.camera, the API1 shim: Camera2Client) ── Google's camera HAL (Lyric) ── LWIS
```
* The container runs `media.camera` and has `/system/lib64/libdroidmedia.so`; `droidmedia` on the host is an empty package.
* `libgstdroid.so` ships in `/usr/lib/gstreamer-1.0-gated/`, outside the default plugin path, because loading it can hang a GStreamer client
  on a base without the OMX service. `gst-droid-gate.service` checks (`binder-ping android.hardware.media.omx@1.0::IOmxStore/default`) and
  adds the directory to `GST_PLUGIN_PATH` **in the systemd manager environment only**: units see it, an adb shell does not (the tools set
  it themselves). On this phone the gate opens: `droidcamsrc` loads (`gst-inspect-1.0 droidcamsrc` -> "Android HAL camera source").
* `camera-droid-heal.service` is for sargo's wedged provider and is off here (no `/etc/gst-droid/camera-heal.conf`).
* `droidcam2v4l2.service` (droidmedia camera to a v4l2loopback device) is skipped for lack of `/dev/v4l2loopback`. It is only for V4L2-only
  consumers; the Camera app and `camera2` do not need it, so no kernel module was built.
* The webOS camera service (`com.webos.service.camera2`) has its own droid plugin, `/usr/lib/camera/libhal-droid.so`: `getCameraList` gives
  `camera1` "Droidbackcamera" (facing back) and `camera2` "Droidfrontcamera", NV21 at 1920x1080, 1280x720 and 640x480, 30 fps.
  `open` and `setFormat` work; its `startPreview` wants a window id (or a shared-memory consumer), so it was not driven from a shell.

## The defect: stills hang on the front camera, and on the back one with the flash off

`droidcamsrc` + `start-capture` returned no image for the front camera, and for the back camera when `flash-mode` was `off`; sizes, ZSL mode
and the flash options did not matter (`auto` and `on` worked on the back camera). The Android log of a failing run ends with
`Camera2-CaptureSequencer: Timed out waiting for shutter notification`, then `waitUntilDrainedLocked: Error waiting for HAL to drain`.

Found by capturing the whole Android log of a working and a failing run, stripping timestamps and diffing the unique lines. Only the failing
run had:

```
E Lyric: snapshot_process_block.cc: CompressJpeg failed: INTERNAL: API PropertyProxy returned error: -1 trying to get property with key:
         ro.product.product.manufacturer; Failed to get make from system properties; Error converting metadata to exif data
E Lyric: snapshot_process_block.cc: Output buffer generation failed.
```
Google's HAL builds the JPEG's EXIF Make and Model from `ro.product.product.manufacturer` and `ro.product.product.model`. Herrie's image has no
`/product/etc/build.prop` (`/product` is `/system/product`, which has none), so the whole `ro.product.product.*` set is empty. The working
runs took a different path ("can't find a ZSL buffer", then the normal capture); the HAL's snapshot path needs the properties.
Proof by experiment: setting `manufacturer` moved the error to `ro.product.product.model`; with brand, device, manufacturer, model and name
set, every capture worked.

## The fix

One line in the bluejay adaptation (`adaptations/bluejay/deviceinfo`, as `deviceinfo_android_props`, the mechanism `start-android-hals.sh`
already has: it `setprop`s each `name=value` before it starts any Android service; these `ro.*` properties are write-once and unset, so
they are accepted):

```
deviceinfo_android_props="ro.product.product.brand=google ro.product.product.device=bluejay ro.product.product.manufacturer=Google ro.product.product.model=Pixel_6a ro.product.product.name=bluejay"
```
The list is space-separated, so the model is `Pixel_6a` (the vendor's own is "Pixel 6a"); it only shows up in the EXIF Model tag.
Patch: `0001-luneos-device-config-bluejay-define-ro.product.produ.patch` (adaptation + `luneos-device-config` PR r14 -> r15, applied after
06/0001 in `apply-series.sh`). Checked from a cold boot: the journal shows `set ro.product.product.* from deviceinfo` five times.

Why not a service: the adaptation hook is the sanctioned place (device config belongs in the adaptation) and it runs before the HAL starts.
The better home is Herrie's Android image build (a product `build.prop`), which would fix every device; any Pixel on this image with the
same HAL (tangorpro, oriole, raven, ...) needs the same line until then.

## Verification (cold boot)

Back camera default / flash off, front camera default / flash off: all four give a JPEG (3840x2160 and 3280x2464, 1.5-1.8 MB); a photo of the
back camera was looked at once (sharp, correct colours and exposure) and deleted. Video, both cameras: 1920x1088 H.264 MP4, 3 s in about 4.6 MB.

Tools (in `hwtest/tools/`, shipped by the hwtest package, they run as root on the phone):
* `camera_still.py [--camera N] [--jpeg WxH] [--preview WxH] [--flash auto|off|on] [--image-mode normal|zsl|hdr]`: the Camera app's pipeline
  (`droidcamsrc`, `imgsrc` into an appsink, the viewfinder into a fakesink), wait for `ready-for-capture`, emit `start-capture`; one JSON line.
* `camera_video.py [--camera N] [--seconds S] [--size WxH]`: `vidsrc` linked to an **encoded** chain (`video/x-h264 ! h264parse ! mp4mux`),
  which makes droidcamsrc use Android's hardware recorder; a raw chain (`droidvenc`) is refused ("Cannot record raw video in raw preview
  mode"), and in video mode `start-capture` / `stop-capture` must be emitted, or the video pad drops every frame ("Client wasn't able to
  handle a received frame"). EOS is watched at the file sink: the unused viewfinder and still pads never send one.

Tests: `camera.service`, `camera.droidcamsrc`, `camera.props` (run by default); `camera.still`, `camera.front`, `camera.video`,
`camera.video_front` (risk `camera`: they open the cameras, run them explicitly); manual `camera.capture` (the Camera app) and `camera.web`.

## Not covered

* The Camera app's UI (viewfinder, switching, flash, video) and web consumers: a person with the phone unlocked.
* Audio in video recordings (gst-droid's AAC elements are ranked out by the gate; FFmpeg's AAC encoder is raised instead).
* Other camera HAL oddities seen in the log, harmless so far: `libcom.android.media.swcodec.apexcodecs.so not found` (a lazy load),
  `gyroscope failed to acquire reader: Direct channel not supported` (the HAL's motion sensors), a front-camera tuning warning.

## Parked (user, 2026-11-23)

* The ultra-wide rear camera: the Camera app offers only camera 0 (back) and 1 (front). The HAL's camera 0 is a logical multi-camera
  (`RearMultiFov`, wide + ultra-wide); reaching the ultra-wide needs zoom below 1x or the physical camera id, not exposed through the API1 shim.
* Cameras inside Waydroid.

## Upstream check (to do, after all hardware works)

* A product `build.prop` in Herrie's Android 16 image (fixes it for every device); then the adaptation line can go.
* Is `ro.product.product.*` also missing on the other Pixel adaptations in the layer (tangorpro)?
