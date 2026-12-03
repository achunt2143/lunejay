# Repos and branches

Everything below is pushed to forks under `achunt2143`. **No PRs are open against any upstream**, and nothing here waits on upstream:
each recipe carries its own patch, so the fork branches build on their own.

## What to use

| Piece | Repo | Branch | Based on | Parent |
|---|---|---|---|---|
| Layer: bluejay bring-up fixes (13 commits) | `achunt2143/meta-webos-ports` | `bluejay/integration-2026-10-28` | `wrynose` as of 2026-10-28 | `webOS-ports/meta-webos-ports` |
| Layer: hardware fixes (8 commits) | `achunt2143/meta-webos-ports` | `bluejay/hardware-fixes` | `bluejay/integration-2026-10-28` | same |
| Layer: Android container, mali fix, pkvm guard (3 commits) | `achunt2143/meta-smartphone` | `bluejay/integration-2026-10-28` | `wrynose` as of 2026-10-28 | `shr-distribution/meta-smartphone` |
| Layer: Samsung LSI host netns (1 commit) | `achunt2143/meta-smartphone` | `bluejay/samsung-lsi-host-netns` | `wrynose` as of 2026-12-01 (`f4079562`) | same |
| Kernel and boot image scripts | `achunt2143/luneos-bootimg-bluejay` | `initial-bringup` | | `Herrie82/luneos-bootimg-bluejay` |
| Source: haptics force feedback | `achunt2143/nyx-modules` | `bluejay/haptics-force-feedback` | `633e23e` | `webOS-ports/nyx-modules` (branch `webOS-ports/webOS-OSE`) |
| Source: AIDL GNSS backend | `achunt2143/nyx-modules-hybris` | `bluejay/gnss-aidl-backend` | `d01ea62` | `webOS-ports/nyx-modules-hybris` (`master`) |
| Source: barometer backend | `achunt2143/qtsensors-sensorfw-plugin` | `bluejay/pressure-sensor-backend` | `4fbf12f` | `webOS-ports/qtsensors-sensorfw-plugin` (`master`) |
| Test suite, fix patches, docs (this repo) | `achunt2143/lunejay` | `main` | | |

### Combining the branches

You need **both** `meta-webos-ports` branches: `hardware-fixes` edits the bluejay adaptation that `integration-2026-10-28` creates.

```sh
git remote add achunt https://github.com/achunt2143/meta-webos-ports.git && git fetch achunt
git checkout -b my-bluejay achunt/bluejay/hardware-fixes    # already contains integration-2026-10-28
```

For `meta-smartphone` the two branches are independent and both are needed. Merging them conflicts only on the `PR = "rNN"` line of
`android-system_1.0.bb` (take the higher number, or add one):

```sh
git remote add achunt https://github.com/achunt2143/meta-smartphone.git && git fetch achunt
git checkout -b my-bluejay achunt/bluejay/integration-2026-10-28
git merge achunt/bluejay/samsung-lsi-host-netns             # fix the PR line, commit
```

Upstream `wrynose` has moved a lot since 2026-10-28 (about 270 commits in `meta-webos-ports`). Rebasing the layer branches onto it conflicts on
`PR` bumps in `waydroid.bb`, `nyx-modules.bb` and `webos-connman-adapter.bb`. Those are mechanical, but the branches were built and
validated on the 2026-10-28 base, so start there.

## Commits by area

| Area | Commit(s) | Repo |
|---|---|---|
| Boot image cmdline, `hci_vhci` module, GKI lists | `e0e6e65` | luneos-bootimg-bluejay |
| Trusty module ordering | `d82bb45` | luneos-bootimg-bluejay |
| Trusty log mirrored to kmsg | `dbae765` | luneos-bootimg-bluejay |
| GKI protected-symbol bypass patch | `3e4bf29` | luneos-bootimg-bluejay |
| Trusty storage fixup | `f308b6293`, `41cdcbd31` | meta-webos-ports |
| Bluetooth (bluebinder, vhci, rfkill) | `78cc2839b`, `fc5b57bd3` | meta-webos-ports |
| biomd (fingerprint HAL wait, AIDL parcelables) | `0b322181c`, `bb135bc86` | meta-webos-ports |
| bluejay adaptation (gbinder API 36) | `7797b2ddc` | meta-webos-ports |
| ConnMan `aware_nmi0`, `wlan-early-up` | `da8aa92f5`, `64e4c5c8e` | meta-webos-ports |
| Display sleep (`bl_power`) | `20ffc7796`, `c79a08010` | meta-webos-ports |
| Waydroid CHECKSUM target | `3807a1ded` | meta-webos-ports |
| mali_kbase fix and `/vendor_dlkm` rbind | `8a26e166`, `193eba84` | meta-smartphone |
| pkvm modprobe guard | `a40ea6aa` | meta-smartphone |
| Samsung LSI host netns | `425b10c2` | meta-smartphone |
| Hardware fixes 01, 05, 06, 07, 09, 10, 13 (recipe side) | 8 commits on `bluejay/hardware-fixes` | meta-webos-ports |
| PmLogLib lock leak | PR `achunt2143/meta-webos-ports#3` | meta-webos-ports |

## Hardware fixes: recipe patch versus source patch

Fixes 05, 09 and 10 touch source repos. Each exists twice on purpose:

* a **recipe patch** in `hardware-fixes`, which is what builds today, and
* the same change as a **source commit** on a branch of the matching source fork, ready to send upstream.

Once a source change is merged upstream, delete the recipe patch and bump the recipe's `SRCREV`. Every patch was checked to apply to the
current upstream tip as well as to the pinned commit (nyx-modules `f987315`, nyx-modules-hybris `5ce95de`, qtsensors-sensorfw-plugin `6fdfaa1`).

To upstream later, add a PR from the fork branch to the parent listed above. Herrie's wrynose branch is where the layer PRs go, not `scarthgap`.
