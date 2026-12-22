#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Add the storage fix to a ready-made LuneOS userdata image, without rebuilding it.

    python3 add-hook-to-image.py userdata.img 56-bluejay-trusty-storage userdata-fixed.img

userdata.img is only read. The result goes to a new file. Needs debugfs and
e2fsck (e2fsprogs), no root, and free space for about three copies of the
system file (use --work for a roomy folder).

The LuneOS system is a filesystem image (rootfs.img) inside another filesystem
image. The hook is added to a copy of the inner one, and only the blocks that
changed are written into the outer one, so everything else stays as it was.
"""
import argparse, os, re, shutil, subprocess, sys, tempfile

BLOCK = 4096
CHUNK = 1 << 20
HOOKS = "/var/lib/lxc/android/pre-start.d"


def debugfs(image, command, write=False):
    args = ["debugfs"] + (["-w"] if write else []) + ["-R", command, image]
    return subprocess.run(args, capture_output=True).stdout


def text(image, command, write=False):
    return debugfs(image, command, write).decode(errors="replace")


def physical(image, inner, logical):
    found = re.findall(r"^(\d+)", text(image, f"bmap {inner} {logical}"), re.M)
    if not found:
        sys.exit(f"cannot map block {logical} of {inner}")
    return int(found[-1])


def blockcount(image, inner):
    return int(re.search(r"Blockcount: (\d+)", text(image, f"stat {inner}"))[1])


def check(image):
    r = subprocess.run(["e2fsck", "-fn", image], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"filesystem check failed on {image}:\n{r.stdout}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("userdata")
    ap.add_argument("hook")
    ap.add_argument("output")
    ap.add_argument("--inner", default="/rootfs.img", help="system file inside the image")
    ap.add_argument("--work", help="folder for temporary files")
    a = ap.parse_args()
    if os.path.exists(a.output):
        sys.exit(f"{a.output} already exists, stopping")
    name = os.path.basename(a.hook)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        sys.exit("run-parts only runs names made of letters, digits, - and _")
    if f"Block size:               {BLOCK}" not in text(a.userdata, "stats -h"):
        sys.exit(f"{a.userdata} is not an ext4 image with {BLOCK}-byte blocks")

    with tempfile.TemporaryDirectory(dir=a.work) as tmp:
        old, new, hook = (os.path.join(tmp, n) for n in ("old", "new", "hook"))
        shutil.copyfile(a.hook, hook)
        subprocess.run(["debugfs", "-R", f"dump {a.inner} {old}", a.userdata],
                       capture_output=True)
        if not os.path.exists(old) or not os.path.getsize(old):
            sys.exit(f"{a.inner} not found in {a.userdata}")
        if "Type: directory" not in text(old, f"stat {HOOKS}"):
            sys.exit(f"this image has no {HOOKS}, so the hook would never run")
        if "Type:" in text(old, f"stat {HOOKS}/{name}"):
            sys.exit(f"{name} is already in this image, nothing to do")
        shutil.copyfile(old, new)
        target = f"{HOOKS}/{name}"
        text(new, f"write {hook} {name}", True)      # lands in /, moved below
        for command in (f"ln {name} {target}", f"unlink {name}",
                        f"sif {target} mode 0100755", f"sif {target} uid 0",
                        f"sif {target} gid 0", f"sif {target} links_count 1"):
            text(new, command, True)
        if debugfs(new, f"cat {target}") != open(hook, "rb").read():
            sys.exit("the hook was not written correctly")
        check(new)

        changed, offset = [], 0
        with open(old, "rb") as f, open(new, "rb") as g:
            while True:
                x, y = f.read(CHUNK), g.read(CHUNK)
                if len(x) != len(y):
                    sys.exit("the system file changed size, stopping")
                if not x:
                    break
                if x != y:
                    changed += [(offset + i) // BLOCK for i in range(0, len(x), BLOCK)
                                if x[i:i + BLOCK] != y[i:i + BLOCK]]
                offset += len(x)
        print(f"{len(changed)} blocks changed in {a.inner}")

        part = a.output + ".unfinished"
        shutil.copyfile(a.userdata, part)
        places = [physical(part, a.inner, n) for n in changed]
        # Every target must hold what we expect before anything is written.
        with open(old, "rb") as f, open(part, "rb") as g:
            for n, p in zip(changed, places):
                f.seek(n * BLOCK)
                want = f.read(BLOCK)
                if p:
                    g.seek(p * BLOCK)
                if (g.read(BLOCK) if p else bytes(BLOCK)) != want:
                    sys.exit(f"block {n} is not where it should be, stopping")
        # A block of zeros may have no space of its own yet.
        for i, p in enumerate(places):
            if not p:
                before = blockcount(part, a.inner)
                text(part, f"bmap -a {a.inner} {changed[i]}", True)
                places[i] = physical(part, a.inner, changed[i])
                if not places[i]:
                    sys.exit("could not assign a block, stopping")
                if blockcount(part, a.inner) == before:
                    text(part, f"sif {a.inner} blocks {before + BLOCK // 512}", True)
        with open(new, "rb") as f, open(part, "r+b") as g:
            for n, p in zip(changed, places):
                f.seek(n * BLOCK)
                g.seek(p * BLOCK)
                g.write(f.read(BLOCK))
        check(part)
        p = subprocess.Popen(["debugfs", "-R", f"cat {a.inner}", part],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        with open(new, "rb") as f:
            while True:
                x, y = f.read(CHUNK), p.stdout.read(CHUNK)
                if x != y:
                    sys.exit("the finished image does not match, do not use it")
                if not x:
                    break
        os.rename(part, a.output)
    print(f"done, checked: {a.output}")


if __name__ == "__main__":
    main()
