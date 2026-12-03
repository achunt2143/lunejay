#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Take one still photo through gst-droid's droidcamsrc, the way the LuneOS Camera app does.

  camera_still.py [--camera N] [--out FILE] [--jpeg WxH] [--preview WxH] [--flash auto|off|on] [--image-mode normal|zsl|hdr] [--preview-seconds S] [--timeout S]

Builds the app's pipeline (droidcamsrc, imgsrc into an appsink, the viewfinder into a fakesink so the
HAL runs its preview), waits until the element says it is ready for a capture, emits "start-capture"
and writes the JPEG that arrives. Prints one JSON line: ok, file, bytes, jpeg width/height, brightness.
Camera 0 is the back camera, 1 the front on the Pixel 6a.

droidcamsrc lives in /usr/lib/gstreamer-1.0-gated, which gst-droid-gate.service adds to the *systemd*
environment only, so a shell has to say so: this script sets the same GST_PLUGIN_PATH and registry
unless the caller already did. Run it as root.
"""
import argparse
import json
import os
import sys

os.environ.setdefault('GST_PLUGIN_PATH', '/usr/lib/gstreamer-1.0-gated')
os.environ.setdefault('GST_REGISTRY', '/var/cache/xdg/gstreamer-1.0/registry-droid.bin')
os.environ.setdefault('XDG_CACHE_HOME', '/var/cache/xdg')

import gi  # noqa: E402

gi.require_version('Gst', '1.0')
from gi.repository import GLib, Gst  # noqa: E402


def jpeg_size(data):
    """Width and height from the first SOFn marker of a JPEG, or (None, None)."""
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xC0, 0xC1, 0xC2):
            return (data[i + 7] << 8 | data[i + 8], data[i + 5] << 8 | data[i + 6])
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        i += 2 + (data[i + 2] << 8 | data[i + 3])
    return (None, None)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--camera', type=int, default=0)
    ap.add_argument('--out', default='/tmp/camera-still.jpg')
    ap.add_argument('--jpeg', help='JPEG size, WxH (default: what droidcamsrc negotiates)')
    ap.add_argument('--preview', help='viewfinder size, WxH')
    ap.add_argument('--flash', choices=['auto', 'off', 'on'], help='droidcamsrc flash-mode (its default is auto)')
    ap.add_argument('--image-mode', choices=['normal', 'zsl', 'hdr'], help='droidcamsrc image-mode (its default is normal)')
    ap.add_argument('--preview-seconds', type=float, default=3.0, help='let focus and exposure settle first')
    ap.add_argument('--timeout', type=float, default=25.0)
    a = ap.parse_args()

    Gst.init(None)
    def size(spec):
        return ',width=%s,height=%s' % tuple(spec.lower().split('x')) if spec else ''
    desc = ('droidcamsrc name=cam camera-device=%d '
            'cam.imgsrc ! capsfilter caps=image/jpeg%s ! appsink name=img emit-signals=false async=false sync=false '
            'cam.vidsrc ! fakesink async=false '
            'cam.vfsrc ! capsfilter caps=video/x-raw,format=NV21%s ! fakesink sync=false async=false'
            % (a.camera, size(a.jpeg), size(a.preview)))
    result = {'ok': False, 'camera': a.camera}
    try:
        pipeline = Gst.parse_launch(desc)
    except GLib.Error as e:
        result['error'] = 'cannot build the pipeline: %s' % e.message
        print(json.dumps(result))
        return 1

    cam = pipeline.get_by_name('cam')
    if a.image_mode:
        cam.set_property('image-mode', {'normal': 0, 'zsl': 1, 'hdr': 2}[a.image_mode])
    if a.flash:
        cam.set_property('flash-mode', {'auto': 0, 'off': 1, 'on': 2}[a.flash])
    img = pipeline.get_by_name('img')
    loop = GLib.MainLoop()
    errors = []

    def on_message(_bus, msg):
        if msg.type == Gst.MessageType.ERROR:
            err, dbg = msg.parse_error()
            errors.append('%s (%s)' % (err.message, (dbg or '').split('\n')[0]))
            loop.quit()
        return True

    bus = pipeline.get_bus()
    bus.add_signal_watch()
    bus.connect('message', on_message)

    pipeline.set_state(Gst.State.PLAYING)
    state = {'sample': None, 'asked': False}

    def settled():
        # ready-for-capture says the HAL can take a picture now
        if cam.get_property('ready-for-capture'):
            state['asked'] = True
            GLib.idle_add(pull)
        else:
            GLib.timeout_add(200, settled_retry)
        return False

    def settled_retry():
        return settled()

    def pull():
        cam.emit('start-capture')
        state['sample'] = img.emit('try-pull-sample', int(max(a.timeout - a.preview_seconds, 5) * Gst.SECOND))
        loop.quit()
        return False

    GLib.timeout_add(int(a.preview_seconds * 1000), settled)
    GLib.timeout_add(int(a.timeout * 1000), lambda: (errors.append('timed out'), loop.quit(), False)[2])
    loop.run()

    sample = state['sample']
    if sample is not None:
        buf = sample.get_buffer()
        ok, info = buf.map(Gst.MapFlags.READ)
        if ok:
            data = bytes(info.data)
            buf.unmap(info)
            with open(a.out, 'wb') as f:
                f.write(data)
            w, h = jpeg_size(data)
            result.update({'ok': data[:2] == b'\xff\xd8', 'file': a.out, 'bytes': len(data), 'width': w, 'height': h,
                           'caps': sample.get_caps().to_string()[:80]})
    elif not errors:
        errors.append('no image arrived')
    if errors:
        result['error'] = '; '.join(errors)
    pipeline.set_state(Gst.State.NULL)
    print(json.dumps(result))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
