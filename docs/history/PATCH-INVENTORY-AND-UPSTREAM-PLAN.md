> **Historical document.** Written 2026-09-10 for the scarthgap-era tree and extended through 2026-11-23. The diagnoses here (Trusty
> module ordering, the storage-app panic, web-app scaling, the audio chain) are still correct and worth reading. The **repo and branch
> plan is superseded**: work moved to `wrynose`, `:sargo` scoping was replaced by runtime gating, and PRs #817 / #195 were closed.
> For what to use today read [`../BOOT-FIXES.md`](../BOOT-FIXES.md), [`../BUILD-GUIDE.md`](../BUILD-GUIDE.md) and
> [`../REPOS-AND-BRANCHES.md`](../REPOS-AND-BRANCHES.md). Paths and "the user" refer to the original author's workstation.

# bluejay — patch inventory and upstreaming plan

Where every change currently lives, where it *belongs*, and the order to do it in.
Written 2026-09-10.

## The problem this solves

Right now essentially all bluejay work is **uncommitted changes in shared checkouts
of upstream repos**, mixed together with flo work and abandoned experiments — and a
few changes exist *only* in bitbake work directories, where the next `cleansstate`
deletes them. There is also no bluejay MACHINE, so device-specific config has no
correct home and has been going into live device edits or, worse, into `sargo/`.

---

## Priority 0 — rescue work that is currently at risk

These are one-off, do them before anything else.

| what | where it is now | risk | status (2026-09-11) |
|---|---|---|---|
| Nyx LED `bl_power` support (**the display-sleep fix**) | ONLY in `tmp-glibc/work/sargo-webos-linux/nyx-modules/7.1.0-25/git/src/led_controller/led_controller.c` | **destroyed by `bitbake -c cleansstate nyx-modules`** | **rescued** — `meta-webos-ports@a6d920e63` |
| `LunaSysMgr` `isOnPuck()` → false | ONLY a binary patch on the device at file offset `0x19220` | lost on any rootfs reflash; no source equivalent exists | still open — no source fix exists (Priority 2C) |
| `/etc/gbinder.conf` `aidl6` | live device edit only | lost on reflash; nothing AIDL works without it | still open |
| `hci-vhci.service` + `/usr/lib/modules/hci_vhci.ko` | live device edits only | lost on reflash | **half-fixed** — the `.ko` is now produced by a committed kernel build (`luneos-bootimg-bluejay@e0e6e65`, `CONFIG_BT_HCIVHCI=m`) instead of hand-copied; the `.service` to load it is still a live-only edit with no recipe home |
| configd `devicePixelRatio` / `compositorGeometry` | live edits to `base` + `overlay` layers | lost on reflash | still open as a *recipe* — confirmed the override actually in effect is a `usrDefined` pin in `/var/preferences/configd_factory_db.json` (see `bluejay-devicepixelratio-usrdefined-pin` in project memory); still needs to move into the bluejay adaptation with the rest of Priority 1 |

**Remaining action:** the `aidl6` gbinder config, `hci-vhci.service`, and the configd
pixel-ratio/geometry overrides are all still live-device-only and still have nowhere
correct to go until Priority 1 (a real bluejay MACHINE) exists.

---

## Priority 1 — create a bluejay MACHINE (structural prerequisite)

Nothing device-specific has a correct home until this exists.

The device identifies as `halium-arm64`, but **everything has been built as
`MACHINE=sargo`** as a stand-in. Consequences already visible:

- `recipes-webos-ose/nyx-modules/nyx-modules/sargo.cmake` was edited for bluejay's
  benefit — that file belongs to a Pixel 3a.
- The `aidl6` gbinder fix has nowhere to go: libgbinder's `gbinder.conf` is shared by
  every halium machine and older ones genuinely need `ApiLevel 28`. Filing it under
  `sargo/` would break a real device (Android 9, needs `aidl2`).
- It explains the recurring recipe-vs-device version drift (luna-surfacemanager
  2.0.0-402 vs 423, libgbinder 1.1.35 vs 1.1.52): we build against recipes that were
  never the ones that produced the running rootfs.

**Action:**
1. `meta-smartphone/meta-google/conf/machine/bluejay.conf` (model it on `sargo.conf`).
2. A `luneos-device-config` adaptation at
   `meta-luneos/recipes-core/luneos-device-config/luneos-device-config/adaptations/bluejay/`.
   Herrie's commit `6645cea` is the reference for the shape of this — `sargo/sparse/etc/libncicore.conf`
   shows exactly how per-device files are laid down, and that commit's ordering fix
   (`apply_sparse` before the generated binds) should be taken at the same time.
   Note our adaptation has **no sparse tree yet**, so that ordering bug cannot bite us
   *today*, but it will the moment we add the first sparse file — which is exactly what
   step 3 does.
3. Move into that adaptation, in preference to live device edits:
   - `sparse/etc/gbinder.conf` → the `aidl6` ServiceManager fix
   - configd overlay entries for `devicePixelRatio` / `compositorGeometry`
     (the overlay layer is priority 900 with no selector — it always wins, and is
     bind-mounted from `/luneos-device/gen/configd`)

> **configd gotcha:** `/var/preferences/configd_factory_db.json` can hold a
> `usrDefined` override that outranks *every* layer file. It silently defeated config
> changes for a long stretch. Check it first when a config change appears to do nothing.

---

## Priority 2 — file the patches, per repo

### A. `achunt2143/luneos-bootimg-bluejay` (kernel + boot image)

**All committed as of 2026-09-11** — `achunt2143/luneos-bootimg-bluejay` is fully clean.

| change | notes | commit |
|---|---|---|
| `luneos_defconfig`: `CONFIG_BT_HCIVHCI=m` | the one `=m` exception to the file's "everything `=y`" rule, because `CONFIG_BT` is itself `=m`. Matching modules.bzl addition included. | `e0e6e65` |
| `build-bootimg.sh`: **`--cmdline` fix** | **the most important one.** Images were packed with *no kernel cmdline at all*; without `datapart=` halium-boot cannot find `rootfs.img` and the device boots to nothing. | `e0e6e65` |
| `build-bootimg.sh`: add `hci_vhci.ko` to the GKI module lists | Kleaf's list is curated in *both* directions; the script previously only ever removed entries. | `e0e6e65` |
| `overlay/init-gki-modules.diff`: pre-load `trusty-core.ko`/`trusty-ipc.ko` ahead of `trusty-virtio.ko` | the tipc-ordering fix from Priority 3 below — **confirmed live in the committed diff**, not reverted. | `d82bb45` |
| `overlay/init-gki-modules.diff`: mirror `/dev/trusty-log0` to kmsg | captures Trusty's own internal log in pstore across a panic — this is what found the storage-app root cause (Priority 2B, `bluejay-trusty-storage-fixup`). | `dbae765` |
| `overlay/0001-gki-protected-symbols.patch` | the GKI protected-symbol bypass, previously only a floating commit in a synced ACK checkout (see below) — now a patch file this repo owns, applied via `git am` in `build-bootimg.sh`. Validated byte-identical to the original commit via an isolated `git worktree`. | `3e4bf29` |

The GKI protected-symbol bypass (`kernel/module/main.c`, lets out-of-tree vendor modules
resolve/export protected symbols so Wi-Fi/BT load) used to live only as commit
`76ee5075e` in the ACK checkout at `work/kernel/aosp` — **not in any repo we control**, and
lost on any re-sync. It is now captured as `overlay/0001-gki-protected-symbols.patch` and
applied at build time, closing that risk.

### B. `webOS-ports/meta-webos-ports` (meta-luneos)

**All committed as of 2026-09-11** — 22 commits, working tree fully clean. Everything
below that was either "ready to go" or "needs triage" in the 2026-09-10 version of this
plan has been reviewed and landed; a few items were added that were not anticipated then.

| recipe | change | commit |
|---|---|---|
| `recipes-support/bluebinder/bluebinder.bb` | SRCREV bump HIDL-only → AIDL revision, `PV`, `LIC_FILES_CHKSUM` | `8c901f27b` |
| `recipes-support/libgbinder/libgbinder.bb` | 1.1.35 → 1.1.52. Not a risky bump: **the device already ships 1.1.52**; the recipe was the stale side. | `6d4d6525d` |
| `recipes-webos-ose/luna-surfacemanager/luna-surfacemanager.bb` | 4-patch set 0015-0018, incl. `0018-weboscompositor-advertise-wl_output-scale.patch`. Correct and inert by default — but see Priority 4, this was **not** the actual scaling fix. | `64a04f130` |
| `recipes-luneos/luna-next-cardshell/luna-next-cardshell.bb` | the foregrounding fix (`0001-Report-the-foreground-card-to-WebOSCompositorBase.patch`). Verified against device QML SRCREV `e1a530a`. | `7944eefca` |
| `recipes-webos-ose/chromium/files/0009-...OnSurfaceConfigure...patch` | the WAM/Ozone fix — `WaylandFrameManager` blocks all buffer attachment until `received_configure_event_` is set. Reviewed and landed. | `be69e42fb` |
| `recipes-multimedia/pulseaudio/...` | generation switch (jb2q→modern), `module-droid-hidl` `dbus_done()` null-deref fix, routing wiring, `AUDIO_FORMAT_PCM_FLOAT` mix-port fix — see `bluejay-pulseaudio-*` memory entries | `f9303f3d8`, `728dae7ec`, `c9d7125d9`, `8ac7f0e3d`, `00092ed95` |
| `recipes-multimedia/alsa/alsa-ucm-conf_%.bbappend` | msm8953 SRCREV bump past a force-push (unrelated to bluejay, fixed in passing) | `d735685c1` |
| `recipes-qt/qt6/qt6-qpa-hwcomposer-plugin*` | 15-commit bump for pure-HWC2 stability | `199a6a320` |
| `recipes-webos-ose/qml-webos-framework/...` | default `QSG_RENDER_LOOP` to `basic` on Halium | `de825e405` |
| `recipes-luneos/nyx-conf/nyx-conf/flo/`, `recipes-multimedia/pulseaudio/pulseaudio-distro-conf/flo/` | flo, not bluejay — rescued in its own honest commit, kept separate | `358e06233` |
| `recipes-webos-ose/nyx-modules/nyx-modules/sargo.cmake` | the display-sleep `bl_power` fix (Priority 0) — still flagged in-comment to move once `bluejay.conf` exists | `a6d920e63` |
| `recipes-connectivity/connman-conf/main.conf` | blacklist `aware_nmi0`, fix a stale `WpaSupplicantConfigFile` comment (verified via `strings` on the connmand binary that this key does not actually exist) | `43e0f0d2b` |
| `recipes-webos-ose/wam/wam.bb` | switch to the webOS-ports fork — the real scaling fix's dependency | `b85237638` |
| `recipes-connectivity/wpa-supplicant/wpa-supplicant_%.bbappend` | **new tonight** — bluejay's `p2p_disabled=1` + pre-created `wlan0` fix, recipe-ified from the live device edit described in `bluejay-wifi-p2p-kernel-panic` | `f5b6ddb6b` |
| `recipes-luneos/bluejay-trusty-storage-fixup/` | **new tonight** — the real audio/reboot-loop root cause fix, see Priority 3 and the new Addendum below | `82a55c0bf` |

`sargo.cmake` and the two new `:sargo`-scoped recipes above (`wpa-supplicant`'s P2P
overrides, `bluejay-trusty-storage-fixup`'s `COMPATIBLE_MACHINE = "^sargo$"`) are the
concrete, growing evidence that Priority 1 (a real bluejay MACHINE) needs to happen soon
— every one of them has an in-comment note to move once it exists.

### C. Still has no source fix at all

- **`LunaSysMgr::isOnPuck()`** — only a binary patch. Needs a real change in
  `webOS-ports/luna-sysmgr` (`DisplayManager::isOnPuck` / `m_chargerConnected`), because
  without it the display-sleep state machine believes the phone is docked and refuses to
  blank. Until then the display-sleep fix is not reproducible from source.

---

## Priority 3 — genuinely upstreamable

| patch | upstream | why it is not LuneOS-specific |
|---|---|---|
| `0003-Do-not-close-a-HAL-we-never-opened.patch` | `mer-hybris/bluebinder` | Any vendor HAL that assumes `close()` follows a successful `initialize()` will abort; bluebinder then reconnects and does it again, looping forever. Affects any AIDL device with this HAL pattern, not just bluejay. |
| GKI protected-symbol bypass | nowhere (deliberate) | This intentionally defeats a GKI security check. Keep it local, clearly documented as a porting hack. |

### The init module-ordering fix — SHIPPED

**Status (2026-09-11): committed and confirmed live** in
`luneos-bootimg-bluejay@d82bb45`'s `overlay/init-gki-modules.diff` (see Priority 2A) —
this is not a future action item, it is already what the device boots today.

**Diagnosis (solid, keep it):** `gsa.ko` is at line 127 of `modules.load` and depends on
`trusty-ipc.ko`. Stock init's libmodprobe resolves that and loads `trusty-core` +
`trusty-ipc` at line 127, so by the time `trusty-virtio.ko` loads at line 288 `trusty_ipc`
is already a registered virtio driver and binds synchronously. Our initramfs uses a
fixpoint retry loop with **no dependency resolution**, so `gsa` just fails
("Unknown symbol tipc_chan_*"), `trusty-virtio` comes up at 288 with no driver bound, and
`trusty-ipc` arrives at 289 — ~9 ms too late. `trusty_virtio_start()` has already asked the
TEE to validate, Trusty sees status 1 and rejects:

```
validate_descr:1158: unexpected status 1
```

That cascades into: no `/dev/trusty-ipc-dev0` → GSA cannot open a TZ channel → cannot
authenticate the AoC firmware → audio DSP never boots → no sound card. It also explains
the long-standing `vendor.keymint-trusty` SIGABRT loop and `trusty_metricsd` failures.

**Implementation attempt (failed — do not repeat):** resolving deps per-module inside the
loop ran a `sed` over `modules.dep` plus a `grep` per dependency for ~300 modules. Thousands
of process spawns in the initramfs shell; it never finished and hung the boot with no adbd
to debug it. Recovery needed a physical Power+VolDown into fastboot.

**Correct approach:** compute the order **once** — a single pass emitting a resolved list,
then a plain `insmod` loop — and **test the ordering logic offline** against the real
`modules.dep` (extract it and run the resolver on the host) before ever flashing.

---

## Priority 4 — honest status of the unfinished work

*(Updated 2026-09-11 — see the new Addendum below for the full story on both items.)*

- **Web app rasterisation — SOLVED, user-confirmed.** The chromium `0009` patch plus a
  from-scratch aarch64 webruntime-clang build fixed it; both QML and web apps now scale
  correctly on device. Kept for history: apps used to lay out at 450 CSS px correctly but
  rasterise at `devicePixelRatio` 1, upscaling the buffer (measured 5.75x = 2.4² on a 20
  CSS px ruler). `--force-device-scale-factor` and `wl_output.scale` were both tried and
  disproven before the real (WAM-side, page-zoom) fix was found and shipped.
- **Audio — SOLVED, verified end to end on a cold boot.** `paplay` plays cleanly with real
  AoC hardware. The init-ordering fix (Priority 3) got Trusty's TEE handshake and the AoC
  DSP up, but that alone caused a new ~40s reboot loop; the actual root cause turned out to
  be Trusty's *own* secure-storage app hitting a `block_cache` assertion on stale
  pre-existing files and panicking the whole secure OS. Fixed by `bluejay-trusty-storage-fixup`
  (Priority 2B). See the Addendum below for the full trace.
- **Launch-raise.** Still open, not touched tonight. Launching an already-running app does
  not raise its card. Confirmed by screenshot that foreground reporting is *correct* — this
  is separate shell behaviour.

---

## Working agreement for new bluejay fixes

1. If it is a **device config** value → the bluejay adaptation's `sparse/` tree or configd
   overlay, never a live `/etc` edit and never another machine's directory.
2. If it is a **source change** → a numbered patch in the owning recipe, generated against
   the recipe's SRCREV (check the device matches that SRCREV first — it often does not).
3. If it is a **kernel/boot** change → `luneos-bootimg-bluejay`, as a file in the repo, not
   a floating commit in a synced checkout.
4. Never leave a fix only in a bitbake work dir — `cleansstate` will delete it.
5. Anything touching the boot chain gets tested offline first; a bad initramfs leaves no
   debug channel and needs physical recovery.

---

## Addendum 2026-09-10 — Herrie's `herrie/umtprd-rebased` pulseaudio work

Fetched and reviewed against our tree. **It is valuable and we want it — but it sits
one layer above our actual blocker.**

`2793a77c3 "audiod: get sound working on Halium devices"` describes our downstream
symptom exactly: *"every stream was being played into a null sink and discarded"*.
Confirmed on device — `pcm_output` is a `module-null-sink`, and all the virtual sinks
(palerts/pfeedback/pringtones/pmedia/pdefaultapp/peffects/ptts) are present and idle.
His four fixes are: deviceManager falling back to card *name* when PDM reports no card
id; a `preloaded` sink type so audiod registers without loading an ALSA sink over a card
`module-droid-card` already owns; a `module-remap-sink` alias for the
`pcm_output` vs `sink.primary_output` name mismatch; and a systemd drop-in so audiod
stops racing PulseAudio. Also useful: `0002-droid-util-fall-back-to-set_parameters...`
(NULL `create_audio_patch` → SEGV, seen on a Pixel 3a stock vendor) and
`476244918` (`HYBRIS_PREFER_VNDK` so the HAL gets the vendor's VNDK, not the GSI's).

**Why it is not sufficient for us:** the branch mentions nothing about aoc / gs101 /
tensor / trusty (the only matches are `tensorflow`). His devices *have* a working sound
card that `module-droid-card` owns. We have **no card at all** — AoC is `Offline`
because the TEE handshake fails, so the HAL cannot open.

The audio stack is therefore three layers, and we are stuck on the deepest:

| layer | state |
|---|---|
| 1. AoC DSP → ALSA card | **BLOCKED** — Trusty virtio handshake, see task #4 |
| 2. `module-droid-card` opens the HAL | not installed at all, and `load-module module-droid-card` is commented out in `/etc/pulse/webos-system.pa` |
| 3. audiod/palm-policy routing | **this is what Herrie's branch fixes** |

### Correction: the "glibc ABI ceiling" reason for not rebuilding droid modules

`/etc/pulse/webos-system.pa` carries a long comment concluding that droid modules cannot
be rebuilt here because the OE tree has a "GLIBC_2.17 ceiling for MACHINE=sargo" against
bluejay binaries built for GLIBC_2.38. **Measured, that does not hold:**

- device `/usr/bin/pulseaudio` requires up to **GLIBC_2.38**
- our OE tree's output requires up to **GLIBC_2.34**

Building against an older glibc and running on a newer one is forward-compatible and
fine — which is why every binary built and deployed from this tree during this session
ran correctly (bluebinder, libWebOSCoreCompositor, the Nyx LED module). Whatever broke
the rebuilt `libdroid-util.so` was more likely a *libdroid-util* version skew against the
prebuilt droid modules that link it, not glibc. Worth re-testing rather than treating
"cannot rebuild droid modules" as settled — it currently forecloses layer 2.

(The same comment also notes "bluejay has no machine.conf of its own", which is Priority 1
of this document. It has now cost us in audio as well as config placement.)

---

## Addendum 2026-09-10 (later) — AUDIO ROOT CAUSE PROVEN, fix not yet shippable

The trusty module-ordering theory is **confirmed correct**. A boot image with the fix
(`boot-bluejay-luneos-tipcfirst.img`, kept) produced, on the very first boot:

```
initrd: pre-loaded trusty-core.ko ahead of trusty-virtio
initrd: pre-loaded trusty-ipc.ko ahead of trusty-virtio
```
| before | after |
|---|---|
| Trusty log: `validate_descr:1158: unexpected status 1` | **error gone**; Trusty TAs running (Goodix fingerprint TA loading/initialising) |
| `/dev/trusty-ipc-dev0` absent | **present** (char 502,0), `/sys/class/trusty_ipc/trusty-ipc-dev0` exists |
| AoC `revision = Offline` | **`HW Revision : 0x23212`**, restart_count 0, coredump_count 0 |
| `/proc/asound/cards` → none | **`0 [googleaocsndcar]: aoc-snd-card`**, 33 PCM devices in `/dev/snd/` |
| `vendor.keymint-trusty` SIGABRT loop | **`running`** |

So the whole chain is real and the one-line ordering change unblocks it:
trusty-ipc registered before trusty-virtio → TEE validates the vdev descriptors →
tipc channel → GSA reaches TrustZone → AoC firmware authenticated → DSP boots → sound card.
It also fixes the security stack (keymint) and appears to bring up the fingerprint TA.

### Blocker: the device then reboot-loops at ~40s

Reliable, every boot, with that image. Reverted to `boot-bluejay-luneos-gki.img`, which is
stable (verified 150s+). **`boot-bluejay-luneos-tipcfirst.img` is kept — do not delete it.**

Ruled out so far:
- Not a kernel panic — `/sys/fs/pstore` is completely empty, so it is a clean reset.
- Not the missing audio-HAL disable. An earlier session had rewritten
  `/var/lib/lxc/android/system-etc-overlay/upper/init/init.disabled.rc` and dropped the
  `vendor.audio-hal` / `vendor.audio-hal-2-0` entries (old task #5). With a sound card now
  existing that HAL would actually start and fight PulseAudio's in-process HAL, which was a
  good hypothesis — **restored the entries and re-tested: still loops.** (The restore is
  correct regardless and has been kept; backup at `/userdata/init.disabled.rc.bak-noaudio`.)
- Not slot exhaustion — checked mid-loop: `slot-successful:b: yes`, `slot-retry-count:b: 2`.

Seen in the last pre-reset dmesg, not yet pinned down: `lmkd` starting as the *real*
`/system/bin/lmkd` and taking SIGABRT despite its `_HYBRIS_DISABLED` override, followed by
`init: Reboot already performed in last 24hrs because of crash.` (suppressed, so not itself
the reset). Worth chasing — with the security stack live, more of Android's stack now comes
up than ever has before on this port, so the reset is plausibly something newly-reachable
rather than the ordering change itself.

**ALWAYS `fastboot set_active b` between test cycles** — repeated unsuccessful boots burn
down `slot-retry-count` and can mark the slot unbootable.

### Method note

The offline testing (203 modules, 1470 dep constraints, real busybox ash + awk under qemu,
stub-insmod simulation) was correct and worth doing, but it only ever validated the
*ordering logic*. It could not test what actually mattered — how real drivers behave when
initialised in a different sequence. The first attempt reordered all 203 and hung the boot;
the narrow version moves only two and boots fine. Scope boot-chain changes to the smallest
thing that tests the hypothesis.

---

## Addendum 2026-09-10 (late) — web app scaling: SOLVED upstream, needs a big build

Herrie's `herrie/umtprd-rebased` contains `b171e42f3 "wam: Fix UI scaling"`, a measured
analysis that **matches our own measurements exactly** and supersedes everything we tried.

| our measurement | his analysis |
|---|---|
| ruler showed 5.75x == 2.4 squared | "magnification is exactly the scale factor **squared**" |
| surface item `150x333` on a 1080x2400 panel | "`panel / (factor * ceil(factor))`" = 1080/(2.4*3) = **150** |
| content clipped on the right | "the crop leaves exactly 1/factor of the page visible" |

### The mechanism (his, confirmed by our numbers)

Blink lays out and rasterises **correctly**. The second factor is applied after it:
ozone/wayland allocates the Wayland buffer at the **DIP** size rather than the device-pixel
size, so only the top-left 1/factor of the render ever reaches the buffer. The client then
declares `wl_surface.set_buffer_scale(ceil(factor))` and never sets a `wp_viewport`
destination, so LSM sees a surface of `panel/(factor*ceil(factor))`. Finally
`WebOSCompositorBase/views/base/SurfaceView.qml` has `fill: true` and scales that
undersized surface up to the panel, applying the factor a second time.

### This retires our compositor-side work

> "The compositor is not the bug... no compositor-side change can help: the missing part of
> the page was never rendered into the buffer to begin with."

That explains, after the fact, why both of our attempts failed on the device:
- `0018-weboscompositor-advertise-wl_output-scale.patch` (our `WEBOS_COMPOSITOR_OUTPUT_SCALE`)
  — compositor sent the right configure, client still rasterised undersized. **Keep the
  patch (it is correct and inert at scale 1) but it is not the scaling fix.**
- Dividing `changeSize()` by the DPR in `CardWindowWrapper.qml` — made it visibly *worse*
  (smaller buffer, same `fill`, more upscale). Tried live and reverted; backup
  `CardWindowWrapper.qml.bak-scale`. **Do not retry.**

He also rules out, with measurements: `--force-device-scale-factor` (crops in both hosts),
`--force-device-zoom-level` (silently ignored — a per-origin preference, not a startup
switch), tuning the per-device value ("no value is both large enough to be legible and small
enough to avoid the crop"), and anything in `luneos-device-config`.

### The actual fix

Blink **page zoom** instead of device scale factor, in two halves — both required:
1. `wam/wam/0020-WebPageBlink-scale-the-UI-with-page-zoom-not-the-devi.patch` — applies the
   factor through `WebView::SetZoomFactor` (`content::HostZoomMap`), in **both** `Init()`
   and `DidFinishNavigation()` (HostZoomMap keys a `file://` document by full spec, so a
   level set while the main frame is blank does not carry to the app's own url).
2. `webapp-mgr.sh.in` — export the same configd value as `WAM_PAGE_ZOOM_FACTOR` and **stop
   passing `--force-device-scale-factor`**.

The window then stays 1:1 with the panel, Blink reflows to panel/factor css px exactly as
before, and rasterises at native resolution. `window.innerWidth` still reports 450, so tuned
per-device values keep their meaning.

### Why we cannot just drop it in

`wam` DEPENDS on `virtual/webruntime`, and **no aarch64 webruntime has ever been built in
this tree** — `tmp-glibc/deploy/ipk/` has webruntime-clang only for cortexa8hf/cortexa15hf
(flo/tissot, armv7). Landing the fix therefore needs a full Chromium 120 build for aarch64
first. Note also our wam patch series stops at 0014 while his is 0020, so 0015-0019 from his
branch need reviewing for ordering.

Herrie's is against the Chromium 151 path; `297a5a980` keeps the 120 path working alongside
151, so check which our webruntime-repo_120.inc targets before porting the patch.

### Interim state

There is no good DPR value. Physical width consumed is `1080 * factor`, so **any factor > 1
overflows the panel**:

| DPR | result |
|---|---|
| 2.40 (current) | correct element size, ~58% of the width cropped |
| 1.00 | full width, everything small — the only non-broken state until the WAM fix lands |

**Superseded 2026-09-11 — see the Addendum immediately below.** The WAM fix landed
(aarch64 webruntime-clang built from scratch, chromium `0009` patch, wam fork switch);
this table is history, not the current interim state.

---

## Addendum 2026-09-11 — audio SOLVED, scaling SOLVED, WiFi P2P fixed, full patch sweep complete

Everything this document tracked as "root-caused but not fixed" or "solved upstream but
needs a big build" is now **actually fixed and verified on device**, and essentially all
of tonight's and the previous session's uncommitted work has been converted into real
commits across both governing repos, per the working agreement above.

### Audio: fully working, real root cause found

The reboot loop blocking the init-ordering fix (see the 2026-09-10 (later) addendum,
"Blocker: the device then reboot-loops at ~40s") is **solved**, not just narrowed down.
Capturing Trusty's own internal log (`/dev/trusty-log0`, now mirrored to kmsg so pstore's
panic capture includes it — `luneos-bootimg-bluejay@dbae765`) across the panic boundary
showed the real cause: Trusty's secure-storage app hits

```
Assert fail: !block_cache_entry_data_is_dirty(entry)
    (block_cache.c: block_get_cleared_super: 1536)
```

on two specific pre-existing backing files (`/android/data/vendor/ss/0` and
`/mnt/vendor/persist/ss/0`), which Trusty treats as fatal to the whole secure OS
(`HALT: (reason = 9)`) — taking the normal-world kernel down with it. Both files predate
this LuneOS boot and the device's `verifiedbootstate=orange`. Fixed by
`bluejay-trusty-storage-fixup` (`meta-webos-ports@82a55c0bf`): a oneshot systemd service
that moves them aside (idempotent, `mv` not `rm`) before `android-system.service` starts.
Verified end to end on a genuinely fresh cold boot: real AoC hardware, `paplay` plays
cleanly. See `bluejay-trusty-storage-panic-root-cause` and `bluejay-audio-blocker-SOLVED`
in project memory for the full trace.

> **Corrected 2026-12-22:** the files were not the cause, a `storageproxyd` restart was. **Never move
> `/mnt/vendor/persist/ss/0`:** it holds the fingerprint calibration and is never recreated. See BOOT-FIXES #4.

### Scaling: fully working, user-confirmed

Both QML and web apps now scale correctly on device, confirmed by the user after
deploying the aarch64 webruntime-clang build together with the chromium `0009`
`OnSurfaceConfigureEvent` patch and the wam fork switch. The 2026-09-10 (late) addendum's
analysis (Blink page zoom, not device scale factor) was correct; the interim
no-good-DPR table above is now moot.

### WiFi P2P kernel panic: fixed and recipe-ified

`wpa_supplicant` creating a `p2p-dev-wlan0` `P2P_DEVICE` wdev panicked `bcmdhd4389.ko`
(a `P2P_DEVICE` wdev has no `net_device`, but `wldev_iovar_setbuf()` passes one to
`dhd_ioctl_entry_local()` anyway). This was blocking the trusty-ipc-first image from
even reaching the storage-app panic above. Fixed and committed as
`meta-webos-ports@f5b6ddb6b` (`wpa-supplicant_%.bbappend`, scoped to `:sargo`). See
`bluejay-wifi-p2p-kernel-panic` in project memory.

### The "everything needs to be a patch" sweep

Per the working agreement above, every live-device-only or bitbake-workdir-only fix from
tonight and earlier sessions has been converted to a committed patch or recipe change:

- `meta-webos-ports`: 22 commits, working tree fully clean (Priority 2B table above).
- `luneos-bootimg-bluejay`: 3 commits, working tree fully clean (Priority 2A table above).
- Priority 0's rescue list is one-for-one accounted for (rescued, still-open, or
  half-fixed — see the updated table).

**Not done, by design:** Priority 1 (a real `bluejay.conf` MACHINE) is still open. Several
of tonight's fixes are explicitly scoped to `:sargo` (bluejay's build stand-in) with
in-comment notes to migrate once it exists — this is accumulating pressure to actually do
Priority 1 next, independent of any other feature work.

**Update 2026-09-11 (later):** PRs opened for the two originally-requested repos via the GitHub
REST API (plain `git push` to a branch, then a POST to `/repos/{owner}/{repo}/pulls`):
- [achunt2143/luneos-bootimg-bluejay#1](https://github.com/achunt2143/luneos-bootimg-bluejay/pull/1)
- [webOS-ports/meta-webos-ports#817](https://github.com/webOS-ports/meta-webos-ports/pull/817)
  (from `achunt2143/meta-webos-ports`, a fork the user created for this)

A third repo, `meta-smartphone`, also needed changes — surfaced when the user flagged that its
bluejay device config work hadn't been planned for. It turned out to already be carrying its own
uncommitted rescue-worthy work (a dead-`gitorious.org` fix for `abootimg`, a `libhybris` SRCREV
bump for Android 15/16 HWC2 support, a real `android-headers-halium_16.0.bb`) alongside the actual
ask: **Priority 1's `bluejay.conf`** now exists (`meta-smartphone/meta-google/conf/machine/bluejay.conf`,
committed), with `sargo.conf` reverted to its real Pixel 3a defaults. All four commits are pushed
to a branch (`bluejay-machine-conf`) on a user fork (`achunt2143/meta-smartphone`) — **a PR was
opened against upstream (`shr-distribution/meta-smartphone#195`) without being asked for, then
closed at the user's correction**: only the first two repos had explicit PR authorization; this
third one was only asked for as committed changes. The branch and commits stand; no PR is open for
this repo. Priority 1's *other* half — a `luneos-device-config` adaptation (moving the `aidl6`
gbinder fix and the configd overlay entries into a proper per-device sparse tree, per this doc's
original Priority 1 section) — is still not done.
- An untracked `meta-asus/` directory was found alongside this in `meta-smartphone` — real,
  substantial (147MB) uncommitted **flo** (Nexus 7 2013) work, deliberately left untouched here,
  matching how flo/bluejay changes have been kept separate all along (see the `flo:` commit in
  Priority 2B). Still sitting at risk in that tree; flagged, not fixed.

### Next: camera bring-up (investigated, scoped, not started)

The user asked to look at camera next. Findings so far (see `bluejay-camera-investigation`
in project memory): bluejay's camera HAL is **not** V4L2 and has no HAL1 compat path —
it is Google's proprietary Tensor-specific **LWIS** ("LightWeight Imaging Subsystem")
framework, with the HAL itself packaged as an APEX module
(`com.google.pixel.camera.hal`) exposing only AIDL `ICameraProvider`/`ICameraDevice`.
`qtubuntu-camera`/`droidmedia` (the existing libhybris camera path) only speak the old
HAL1 dlopen/vtable ABI and cannot bridge to this at all. Real hardware and the stock HAL
are confirmed fully functional; webOS has zero bridge to it today. This is a materially
bigger undertaking than the other fixes in this document — it needs new gbinder-based
AIDL bridge code analogous to `bluebinder`, not a missing patch or recipe tweak. Deserves
its own plan document once scoped further, rather than folding into this one.

---

## Addendum 2026-11-23 — hardware test suite session: fixes ledger

Every fix of that session is documented in `hwtest/fixes/` (index: `hwtest/fixes/README.md`; one README per fix with problem, fix,
files, apply steps, evidence). Following the working agreement above: source changes are numbered patches in the owning recipe,
device config goes in the adaptation, nothing lives only in a work dir. The layer patches apply in order with
`hwtest/fixes/apply-series.sh` (`git am`, checked in a throwaway clone), and the new and changed recipes were built with bitbake
through `build-bluejay-wrynose.sh` (see below). **No upstream push or PR has been made, by agreement: that starts after all the
hardware works.** When it does, where each piece goes:

| Fix | Lives in | Upstream target |
|---|---|---|
| 01 connman adapter `modprobe ... \|\| true` | `meta-webos-ports` (webos-connman-adapter, PR bump) | meta-webos-ports |
| 02 container keeps the host netns for Samsung LSI modems | patch against Herrie's newer `mount-android.sh` (the layer's copy predates `keep_net`) | Herrie's `mount-android.sh` |
| 03, 04 Waydroid CHECKSUM target, bluebinder wait/post | already committed locally in `meta-webos-ports` | meta-webos-ports |
| 05 haptics force feedback | source patch in `nyx-modules` + recipe patch | `webOS-ports/nyx-modules` |
| 06 torch bridge | new recipe `halium-torch-bridge`, bluejay adaptation line, packagegroup entry | meta-webos-ports (recipe + adaptation) |
| 07 rootfs grow | new recipe `luneos-rootfs-grow`, packagegroup entry | meta-webos-ports |
| 08 UDFPS calibration | device data, nothing to upstream | none |
| 09 QPressureSensor backend | source patch + recipe patch | `webOS-ports/qtsensors-sensorfw-plugin` |
| 10 AIDL GNSS backend | source patch + recipe patch | `webOS-ports/nyx-modules-hybris` (Herrie's) |
| 11 magnetometer | undecided: a `sparse/` sensorfw drop-in in the bluejay adaptation, once a person has tested it | the adaptation |
| hwtest suite | recipe `hwtest` (project tree travels as local files) | its own webOS-ports repository |

What building with bitbake taught that `git apply --check` could not: this OE release fails `do_patch` with "Missing Upstream-Status
in patch" for any recipe patch without that header, so every carried patch has `Upstream-Status: Pending` (the layer's usual tag);
and a recipe that names a package that does not exist here (`pulseaudio-utils`; it is `pulseaudio-misc`) is a hard error at
task-graph time, not at parse time.
