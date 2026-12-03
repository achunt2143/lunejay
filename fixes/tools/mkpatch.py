#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Build a patch for a Yocto layer from files on disk, and check that it applies.

  mkpatch.py --layer ~/luneos-build/webos-ports/meta-webos-ports --out 0002-x.patch \\
      --subject "halium-torch-bridge: add the recipe" --body "why, in a few lines" \\
      --add  meta-luneos/recipes-support/foo/foo_1.0.bb=recipe/foo_1.0.bb \\
      --edit meta-luneos/recipes-core/packagegroups/pg.bb=/tmp/edited/pg.bb

--add   LAYER_PATH=SOURCE   a file that does not exist in the layer yet (a "new file" diff)
--edit  LAYER_PATH=SOURCE   the new content of a file that exists in the layer; the old content is
                            read from the layer's working tree

The output is `git apply -p1` / `git am` shaped, relative to the layer root (the directory that holds
meta-luneos/ or meta-smartphone/). The layer is only read: nothing is changed or committed.
"""
import argparse
import difflib
import os
import subprocess
import sys


def lines(path):
    with open(path, newline='') as f:
        return f.read().splitlines(keepends=True)


def with_final_newline(ls):
    if ls and not ls[-1].endswith('\n'):
        ls = ls[:-1] + [ls[-1] + '\n', '\\ No newline at end of file\n']
    return ls


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--layer', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--subject', required=True)
    ap.add_argument('--body', default='')
    ap.add_argument('--author', default='Andrew Hunt <achunt@bellsouth.net>')
    ap.add_argument('--add', action='append', default=[])
    ap.add_argument('--edit', action='append', default=[])
    ap.add_argument('--no-check', action='store_true')
    a = ap.parse_args()

    layer = os.path.expanduser(a.layer)
    parts = []
    for spec in a.add:
        rel, src = spec.split('=', 1)
        if os.path.exists(os.path.join(layer, rel)):
            sys.exit('--add: %s already exists in the layer, use --edit' % rel)
        new = with_final_newline(lines(os.path.expanduser(src)))
        mode = '100755' if os.access(os.path.expanduser(src), os.X_OK) else '100644'
        d = ''.join(difflib.unified_diff([], new, fromfile='/dev/null', tofile='b/' + rel, n=3))
        parts.append('diff --git a/%s b/%s\nnew file mode %s\n%s' % (rel, rel, mode, d))
    for spec in a.edit:
        rel, src = spec.split('=', 1)
        old_path = os.path.join(layer, rel)
        if not os.path.exists(old_path):
            sys.exit('--edit: %s is not in the layer, use --add' % rel)
        old, new = with_final_newline(lines(old_path)), with_final_newline(lines(os.path.expanduser(src)))
        d = ''.join(difflib.unified_diff(old, new, fromfile='a/' + rel, tofile='b/' + rel, n=3))
        if not d:
            sys.exit('--edit: %s is unchanged' % rel)
        parts.append('diff --git a/%s b/%s\n%s' % (rel, rel, d))

    header = 'From: %s\nSubject: [PATCH] %s\n\n%s\n---\n' % (a.author, a.subject, a.body.strip())
    body = ''.join(parts)
    with open(a.out, 'w') as f:
        f.write(header + body)

    if not a.no_check:
        r = subprocess.run(['git', 'apply', '--check', '-p1', '-'], cwd=layer, input=body.encode(),
                           capture_output=True)
        if r.returncode != 0:
            sys.stderr.write(r.stderr.decode())
            sys.exit('the patch does NOT apply to %s' % layer)
        print('ok: %s applies cleanly to %s (%d file(s))' % (os.path.basename(a.out), layer, len(parts)))


if __name__ == '__main__':
    main()
