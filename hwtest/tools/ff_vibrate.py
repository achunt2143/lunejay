#!/usr/bin/env python3
"""Vibrate a Linux force-feedback haptics device (Cirrus cs40l26 on bluejay).

usage: ff_vibrate.py [--dev /dev/input/eventN] [--ms 300] [--period 6] [--mag 0x6000] [--count 1 --gap 200] [--query]

The device is found by name (cs40l26_input) unless --dev is given.  It only
advertises FF_PERIODIC (FF_SINE, FF_CUSTOM) and FF_GAIN, no FF_RUMBLE, so a
sine effect is uploaded, played once, then removed.
FF_GAIN is deliberately not written: the cs40l26 driver treats the value as a
percentage and rejects 0xFFFF ("Gain value 65535 % out of bounds").
"""
import argparse, ctypes, fcntl, os, struct, sys, time
from ctypes import c_uint16, c_int16, c_uint32, c_void_p

EV_FF, FF_PERIODIC, FF_SINE, FF_GAIN = 0x15, 0x51, 0x5A, 0x60

class Envelope(ctypes.Structure):
    _fields_ = [("attack_length", c_uint16), ("attack_level", c_uint16),
                ("fade_length", c_uint16), ("fade_level", c_uint16)]

class Periodic(ctypes.Structure):
    _fields_ = [("waveform", c_uint16), ("period", c_uint16), ("magnitude", c_int16),
                ("offset", c_int16), ("phase", c_uint16), ("envelope", Envelope),
                ("custom_len", c_uint32), ("custom_data", c_void_p)]

class Union(ctypes.Union):
    _fields_ = [("periodic", Periodic), ("pad", ctypes.c_ubyte * 32)]

class Effect(ctypes.Structure):
    _fields_ = [("type", c_uint16), ("id", c_int16), ("direction", c_uint16),
                ("trigger_button", c_uint16), ("trigger_interval", c_uint16),
                ("replay_length", c_uint16), ("replay_delay", c_uint16), ("u", Union)]

def ioc(direction, typ, nr, size):
    return (direction << 30) | (size << 16) | (ord(typ) << 8) | nr

EVIOCSFF = ioc(1, 'E', 0x80, ctypes.sizeof(Effect))
EVIOCRMFF = ioc(1, 'E', 0x81, ctypes.sizeof(ctypes.c_int))

def find_dev(name="cs40l26_input"):
    cur = None
    for line in open("/proc/bus/input/devices"):
        if line.startswith("N: Name="):
            cur = line.split("=", 1)[1].strip().strip('"')
        elif line.startswith("H: Handlers=") and cur == name:
            for tok in line.split("=", 1)[1].split():
                if tok.startswith("event"):
                    return "/dev/input/" + tok
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dev"); ap.add_argument("--ms", type=int, default=300)
    ap.add_argument("--period", type=int, default=6)
    ap.add_argument("--mag", type=lambda s: int(s, 0), default=0x6000)
    ap.add_argument("--count", type=int, default=1, help="play value: how often the effect is repeated")
    ap.add_argument("--gap", type=int, default=0, help="replay.delay in ms")
    ap.add_argument("--query", action="store_true", help="only report the device node")
    a = ap.parse_args()
    dev = a.dev or find_dev()
    if not dev:
        print("FAIL no cs40l26_input device"); return 2
    if a.query:
        print("OK", dev, "sizeof(ff_effect)=%d" % ctypes.sizeof(Effect)); return 0
    fd = os.open(dev, os.O_RDWR)
    e = Effect(); e.type = FF_PERIODIC; e.id = -1; e.replay_length = a.ms; e.replay_delay = a.gap
    e.u.periodic = Periodic(FF_SINE, a.period, a.mag, 0, 0, Envelope(0, 0, 0, 0), 0, None)
    fcntl.ioctl(fd, EVIOCSFF, e)          # kernel fills e.id
    ev = lambda code, val: struct.pack("llHHi", 0, 0, EV_FF, code, val)
    os.write(fd, ev(e.id, a.count))
    time.sleep(a.count * (a.ms + a.gap) / 1000.0 + 0.1)
    fcntl.ioctl(fd, EVIOCRMFF, e.id)
    os.close(fd)
    print("OK vibrated %d ms x%d (gap %d) on %s (effect id %d)" % (a.ms, a.count, a.gap, dev, e.id))
    return 0

sys.exit(main())
