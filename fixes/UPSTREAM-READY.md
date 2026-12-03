# Hardware fixes: branches (prepared and pushed to the achunt2143 forks 2026-12-03, no PRs)

## Layer branches (existing forks, `fork` remote already configured)

| repo (local checkout) | branch | base | contents | push target |
|---|---|---|---|---|
| `~/luneos-build/webos-ports/meta-webos-ports` | `bluejay/hardware-fixes` | `bluejay/integration-2026-10-28` | 8 commits: fixes 01, 05 (recipe half), 06 x2, 07, 09 (recipe half), 10 (recipe half), 13 | `achunt2143/meta-webos-ports` |
| `~/luneos-build/webos-ports/meta-smartphone` | `bluejay/samsung-lsi-host-netns` | `origin/wrynose` (f4079562, 2026-12-01) | 1 commit: fix 02, rebased onto current wrynose; `android-system` PR r16 -> r17 | `achunt2143/meta-smartphone` |

`hardware-fixes` depends on the bluejay adaptation commit already on `integration-2026-10-28` (06 and 13 edit its `deviceinfo`).
Fix 02 is on its own wrynose-based branch so it can be a standalone PR. Herrie's `32dcae85` adds a Samsung RIL rule keyed on
`libsec-ril.so`; bluejay's vendor has `bin/hw/rild_exynos` and `bin/cbd` but no `libsec-ril.so` (checked in `vendor.img`), so that rule
does not match and fix 02 is still needed.

## Source repos (clone in `~/LuneOS/source-forks/`, remote `upstream` = webOS-ports, `fork` = achunt2143)

| local clone | branch | based on (= recipe SRCREV) | PR base branch | fork needed |
|---|---|---|---|---|
| `nyx-modules` | `bluejay/haptics-force-feedback` | `633e23e` | `webOS-ports/webOS-OSE` | `achunt2143/nyx-modules` |
| `nyx-modules-hybris` | `bluejay/gnss-aidl-backend` | `d01ea62` | `master` | `achunt2143/nyx-modules-hybris` |
| `qtsensors-sensorfw-plugin` | `bluejay/pressure-sensor-backend` | `4fbf12f` | `master` | `achunt2143/qtsensors-sensorfw-plugin` |

Each patch was also checked to apply cleanly to the current upstream tip (nyx-modules `f987315`, nyx-modules-hybris `5ce95de`,
qtsensors-sensorfw-plugin `6fdfaa1`). Once a recipe's source lands upstream, its carried recipe patch in `hardware-fixes` is replaced by an
`SRCREV` bump.

Pushed 2026-12-03, all five branches verified on GitHub (tip shas: nyx-modules a094a18b, nyx-modules-hybris 40f75716,
qtsensors-sensorfw-plugin 3253fae9, meta-webos-ports a8e57f8e, meta-smartphone 425b10c2). No PRs opened.
