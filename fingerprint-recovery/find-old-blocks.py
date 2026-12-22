#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Look for a lost version of a Trusty storage file in the deleted space of a partition image.

  find-old-blocks.py persist.img known-copy-1 [known-copy-2 ...]
  find-old-blocks.py persist.img known-copy-1 [...] --rebuild BASE OUT

Trusty's file is encrypted, so contents cannot be read. But most blocks are the same in every version, and a deleted copy
is usually still in one piece. This finds runs of disk blocks that line up with a known copy, then reports the blocks
inside each run that match no known copy: those come from a version you do not have.

--rebuild writes BASE with those blocks put in at their place in the file. Read-only on every input. Work on an image,
never on the phone's live partition."""
import argparse, hashlib, math, os
from collections import Counter

B = 2048  # Trusty storage block size

def entropy(b):
    return -sum(v / len(b) * math.log2(v / len(b)) for v in Counter(b).values())

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('image'); ap.add_argument('known', nargs='+'); ap.add_argument('--rebuild', nargs=2, metavar=('BASE', 'OUT'))
    ap.add_argument('--gap', type=int, default=64, help='most unknown blocks in a row inside one run (default 64)')
    a = ap.parse_args()
    img = open(a.image, 'rb').read(); index = {}
    for n in a.known:
        d = open(n, 'rb').read()
        for i in range(0, len(d), B):
            if any(d[i:i+B]): index.setdefault(d[i:i+B], i // B)
    size = len(d) // B
    runs = []  # [first disk block, last matching disk block, disk block minus file block]
    for k in range(len(img) // B):
        i = index.get(img[k*B:k*B+B])
        if i is None: continue
        if runs and runs[-1][2] == k - i and k - runs[-1][1] <= a.gap + 1: runs[-1][1] = k
        else: runs.append([k, k, k - i])
    found = {}
    for first, last, delta in runs:
        if last - first < 8: continue
        # look a little past the last match too: the run may end in unknown blocks
        new = []
        for k in range(first, min(last + a.gap + 1, len(img) // B)):
            b = img[k*B:k*B+B]
            if b in index: continue
            if not (0 <= k - delta < size) or entropy(b) < 7.8:
                if k > last: break
                continue
            new.append(k - delta); found.setdefault(k - delta, []).append(b)
        print(f'disk {first}-{last}  file blocks {first-delta}-{last-delta}  unknown inside: {len(new)}'
              + (f' ({min(new)}-{max(new)})' if new else ''))
    print(f'file blocks with an unknown version: {len(found)}')
    clash = [i for i, v in found.items() if len(set(v)) > 1]
    if clash: print('WARNING, more than one unknown version of:', clash)
    if a.rebuild and found:
        base, out = a.rebuild
        if os.path.exists(out): raise SystemExit(f'{out} exists, not overwriting')
        r = bytearray(open(base, 'rb').read())
        for i, v in found.items(): r[i*B:i*B+B] = v[0]
        open(out, 'xb').write(r); print('wrote', out, hashlib.sha256(r).hexdigest())

if __name__ == '__main__': main()
