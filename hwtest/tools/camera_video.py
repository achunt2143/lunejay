#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Record a few seconds of video through gst-droid: droidcamsrc in video mode, Android's hardware recorder (encoded H.264 straight from the camera session), an MP4.

  camera_video.py [--camera N] [--seconds S] [--size WxH] [--out FILE] [--timeout S]

Same plumbing as the Camera app's hardware recording: the viewfinder runs into a fakesink (the HAL needs
its preview) and the video pad is linked to an *encoded* chain (h264parse into mp4mux). droidcamsrc picks the
"external recorder" (Android's MediaRecorder) exactly when the caps on vidsrc are encoded; a raw chain (droidvenc)
would be the raw recorder, which is refused in the raw preview mode Qt needs. After S seconds of recording (start-capture to stop-capture) it sends EOS and waits for
the file to be finalised. Prints one JSON line: ok, file, bytes, seconds, and duration/width/height from gst-discoverer when it is installed. No audio.
Camera 0 is the back camera, 1 the front. droidcamsrc sits in the gated plugin directory (see camera_still.py).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

os.environ.setdefault('GST_PLUGIN_PATH', '/usr/lib/gstreamer-1.0-gated')
os.environ.setdefault('GST_REGISTRY', '/var/cache/xdg/gstreamer-1.0/registry-droid.bin')
os.environ.setdefault('XDG_CACHE_HOME', '/var/cache/xdg')

import gi  # noqa: E402

gi.require_version('Gst', '1.0')
from gi.repository import GLib, Gst  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--camera', type=int, default=0)
    ap.add_argument('--seconds', type=float, default=4.0)
    ap.add_argument('--size', default='1920x1080', help='video size WxH')
    ap.add_argument('--out', default='/tmp/camera-video.mp4')
    ap.add_argument('--timeout', type=float, default=40.0)
    a = ap.parse_args()

    Gst.init(None)
    desc = ('droidcamsrc name=cam camera-device=%d mode=2 '
            'cam.vfsrc ! capsfilter caps=video/x-raw,format=NV21 ! fakesink sync=false async=false '
            'cam.imgsrc ! fakesink async=false '
            'cam.vidsrc ! video/x-h264,width=%s,height=%s ! h264parse ! mp4mux ! filesink name=out location=%s'
            % (a.camera, a.size.split('x')[0], a.size.split('x')[1], a.out))
    result = {'ok': False, 'camera': a.camera}
    try:
        pipeline = Gst.parse_launch(desc)
    except GLib.Error as e:
        result['error'] = 'cannot build the pipeline: %s' % e.message
        print(json.dumps(result))
        return 1

    loop = GLib.MainLoop()
    errors = []
    started = {}

    def on_message(_bus, msg):
        if msg.type == Gst.MessageType.ERROR:
            err, dbg = msg.parse_error()
            errors.append('%s (%s)' % (err.message, (dbg or '').split('\n')[0]))
            loop.quit()
        elif msg.type == Gst.MessageType.EOS:
            result['eos'] = True
            loop.quit()
        return True

    # The viewfinder and still pads never send EOS, so the pipeline's own EOS message never comes; what matters is
    # that the muxer has finished the file, which is when EOS reaches the file sink (the Camera app watches the same).
    def sink_event(_pad, info):
        ev = info.get_event()
        if ev is not None and ev.type == Gst.EventType.EOS:
            result['eos'] = True
            GLib.idle_add(loop.quit)
        return Gst.PadProbeReturn.OK

    pipeline.get_by_name('out').get_static_pad('sink').add_probe(Gst.PadProbeType.EVENT_DOWNSTREAM, sink_event)

    bus = pipeline.get_bus()
    bus.add_signal_watch()
    bus.connect('message', on_message)
    pipeline.set_state(Gst.State.PLAYING)
    started['t'] = time.time()

    cam = pipeline.get_by_name('cam')

    def start():
        # in video mode the video pad only streams between start-capture and stop-capture (camerabin emits them)
        cam.emit('start-capture')
        started['t'] = time.time()
        GLib.timeout_add(int(a.seconds * 1000), stop)
        return False

    def stop():
        result['seconds'] = round(time.time() - started['t'], 1)
        cam.emit('stop-capture')
        GLib.timeout_add(300, eos)
        return False

    def eos():
        pipeline.send_event(Gst.Event.new_eos())
        return False

    GLib.timeout_add(1500, start)
    GLib.timeout_add(int(a.timeout * 1000), lambda: (errors.append('timed out waiting for EOS'), loop.quit(), False)[2])
    loop.run()
    pipeline.set_state(Gst.State.NULL)

    size = os.path.getsize(a.out) if os.path.exists(a.out) else 0
    result.update({'file': a.out, 'bytes': size, 'ok': bool(result.get('eos')) and size > 10000})
    if result['ok']:
        try:
            out = subprocess.run(['gst-discoverer-1.0', a.out], capture_output=True, text=True, timeout=30).stdout
            m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', out)
            if m:
                result['duration'] = round(int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)), 1)
            w, h = re.search(r'Width: (\d+)', out), re.search(r'Height: (\d+)', out)
            if w and h:
                result['width'], result['height'] = int(w.group(1)), int(h.group(1))
        except (OSError, subprocess.SubprocessError):
            pass
    if errors:
        result['error'] = '; '.join(errors)
    print(json.dumps(result))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
