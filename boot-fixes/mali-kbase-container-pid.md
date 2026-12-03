# mali_kbase GPU DVFS container-PID crash fix (bluejay)

The single most load-bearing fix on this port, and until 2026-09-24 it existed
**only** as a binary blob on the device (`/var/lib/lxc/android/mali_kbase-patched.ko`)
plus a bind block in `mount-android.sh`. Neither was in any recipe layer, which is
exactly why a rootfs rebuilt from recipes cannot reach a display on this phone.

## What breaks without it

The stock Pixel `mali_kbase.ko` oopses in `gpu_dvfs_kctx_init` the moment the
first GPU context is created **inside the LXC container**. It resolves the
calling process by `kctx->kprcs->tgid` via `find_get_pid()` / `get_pid_task()`,
but that tgid was recorded in the **host** PID namespace and does not resolve in
the container's, so `get_pid_task()` returns NULL and the very next
`task->cred->uid` deref panics.

    pc : gpu_dvfs_kctx_init+0x50/0x1e8 [mali_kbase]
    Comm: binder:235_4  Tainted: G  W  OE  6.1.172-android14-11-maybe-dirty
    Call trace:
      gpu_dvfs_kctx_init  <- gpu_pixel_kctx_init  <- kbasep_platform_context_init
      <- kbase_create_context <- kbase_file_create_kctx <- kbase_ioctl
      <- __arm64_sys_ioctl
    Kernel panic - not syncing: Oops: Fatal exception

Symptom: no display, container respawns, **~32 second reboot loop**. Easy to
misdiagnose as the old Trusty crash — it is not; check the PC.

## The patch

One AArch64 instruction, inside `gpu_dvfs_kctx_init` (which starts at
`.text+0x72c1c`, 484 bytes long):

| | |
|---|---|
| site | `.text+0x72c50` = file offset `0x9cae4` (for the module below) |
| stock | `b9400120` → `ldr w0, [x9]`  — load `kctx->kprcs->tgid` |
| patched | `52800020` → `mov w0, #1` — use PID 1 instead |

PID 1 is the container's own init, always present in a live PID namespace, so a
valid task is found and uid is read from it (DVFS metrics get attributed to init
— harmless), and `pd->stats` is still set, which `gpu_dvfs_kctx_term`
dereferences with no NULL check.

Only `.text` changes — 3 bytes on disk — so KMI and CRCs are intact and the
module loads clean. Signatures are not enforced for it anyway: out-of-tree
vendor modules already load tainted.

## Why it is applied by signature, not by offset

`0x9cae4` is correct only for the exact vendor module below. The patcher instead
searches for an 8-byte signature — the preceding instruction plus the target —
which occurs **exactly once** in the whole module:

    find:    16 21 40 f9  20 01 40 b9     ldr x22, [x8, #0x40] ; ldr w0, [x9]
    replace: 16 21 40 f9  20 00 80 52     ldr x22, [x8, #0x40] ; mov w0, #1

That survives a vendor module rebuild that shifts offsets, and it is idempotent:
after patching, the search pattern is absent and the replacement present exactly
once, so a second run is a verified no-op rather than corruption.

## Verified against

| | |
|---|---|
| module | `/vendor_dlkm/lib/modules/mali_kbase.ko`, 1,913,144 bytes, bp4a factory |
| stock sha256 | `57bd8597509063c4c949f765a91f798b837840bd1db3e51cc7048e8ce1fe947f` |
| patched sha256 | `32c1bf5cf14c3884692aff9f65d5b81fc175c008a9740e63cc59e3bb31516a6e` |

`mali-kbase-fixup` applied to the stock module reproduces the patched module
**byte-for-byte** — confirmed 2026-09-24, which is how the signature approach
was validated against the blob that has actually been booting the device since
2026-09-02.

## Deployment — two parts, both required

`mount-android.sh` is `android-system.service`'s `ExecStartPre`, and it is what
mounts `/vendor_dlkm` in the first place. So generation belongs *inside* it,
immediately before the existing bind — no separate systemd unit, and no
ordering problem to get wrong.

1. **`mount-android.sh`**: after the `vendor_dlkm` mount (~line 356) and before
   the bind block (lines 361–388 of our copy in
   `../../container-debug/mount-android.sh`), call `mali-kbase-fixup` to
   generate `/var/lib/lxc/android/mali_kbase-patched.ko` from the vendor module,
   then bind it over the stock path before the container's init insmods it.
   Both the script and the helper ship in the `android-system` package.
2. **`rbind` in the LXC config** — `/var/lib/lxc/android/config` must read

       lxc.mount.entry = /vendor_dlkm vendor_dlkm bind rbind,optional 0 0

   With plain `bind` the sub-mount is not carried into the container and the
   stock crashing module loads anyway. The base recipe
   (`meta-smartphone/meta-android/recipes-core/android-system/android-system/lxc-config`)
   ships plain `bind`.

## Files here

| file | what it is | commit? |
|---|---|---|
| `mali-kbase-fixup` | the patcher, python3, idempotent, signature-based | yes |
| `mali_kbase-stock.ko` | pulled from the device's own `vendor_dlkm` for validation | **no** — vendor blob |
| `mali_kbase-patched.ko` | the blob that has been booting the device since 09-02 | **no** — vendor blob |

The two `.ko` files are kept here only as the reference pair the signature was
validated against. They are vendor blobs and must not go into a recipe — the
whole point of the patcher is that the device generates its own copy from the
vendor module it already has.
