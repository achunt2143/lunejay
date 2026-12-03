# 07 The rootfs fills up (3.2 GB, 80% used) while userdata has ~100 GB free

**Problem.** On the 20261115 image `/` (a loop-mounted `/userdata/rootfs.img`) was 3.2 GB and 80% full, 600 MB free. Every
installed app, package or log shrinks it; nothing grows it. `sys.rootfs_free` warned.

**Fix, live (done on the phone, 2026-11-23, online, no reboot).** `resize2fs` is NOT in the image, so the one from the
build (`tmp/deploy/ipk/aarch64-halium/e2fsprogs-resize2fs_1.47.4-r0_aarch64-halium.ipk`, same 1.47.4 as the image's e2fsck) was
pushed to /tmp:
```
fallocate -l 6442450944 /userdata/rootfs.img     # the file 3.73 GB -> 6 GiB
losetup -c /dev/loop0                            # the loop device re-reads its size
/tmp/resize2fs /dev/loop0                        # "EXT4-fs (loop0): resized filesystem to 1572864 blocks"
```
Result: 5.8 GB, 2.9 GB free (46%). The kernel log shows the resize and no ext4 errors.

**Fix, for the image.** `luneos-rootfs-grow` (this directory): a self-gating oneshot that does exactly that whenever `/` has less
than 1 GiB free, in 2 GiB steps up to 16 GiB, keeping 8 GiB free on userdata; settings in `/etc/default/luneos-rootfs-grow`.
Needs `e2fsprogs-resize2fs`, `util-linux-losetup`, `util-linux-fallocate` (the recipe draft has the RDEPENDS) and a place in
a packagegroup (`packagegroup-luneos-extended`, or the halium image). It is installed and enabled on the phone now and does
nothing until space runs low; all three branches were run by hand (enough free / at the limit / wrong backing file).
A build-time alternative is a bigger `rootfs.img` from the kit builder (Herrie's `luneos-dev-fastboot-package` step), which does
not help devices already flashed.

**Layer patch.** `0001-luneos-rootfs-grow-add-a-self-gating-rootfs-grow-oneshot.patch` adds the recipe, its two files and the entry in
`LIBHYBRIS_RDEPENDS` of `packagegroup-luneos-extended`; built by bitbake (`luneos-rootfs-grow_1.0-r0_all.ipk`: script, unit, preset).
The draft here uses `${UNPACKDIR}`, which this tree needs.

**Test.** `luneos-hwtest run sys.rootfs_free`.

**Upstream check (to do).** Does the kit or the image already grow rootfs.img? (`resize_userdata_if_needed` in halium-boot
handles userdata, not the rootfs file.)
