# 03 Waydroid: do not let a missing CHECKSUM iptables target stop the container

**Problem.** The Waydroid session never started on the 20261115 image although the images downloaded.
`waydroid-net.sh start` runs under `set -e` and its last iptables rule is `-j CHECKSUM --checksum-fill`; the prebuilt GKI
kernel lacks `CONFIG_NETFILTER_XT_TARGET_CHECKSUM`, so the rule fails ("No chain/target/match by that name") and the whole
container start aborts.

**Fix.** Append `|| true` to the add rule and to the delete rule (patch `0014-data-do-not-let-a-missing-CHECKSUM-target-stop-waydr.patch`
in `recipes-support/waydroid/waydroid/`, `waydroid.bb` PR r18 -> r19). The proper fix is the kernel option (our Yocto
fragment `waydroid-anbox.cfg` already sets it; the prebuilt GKI kernel Herrie ships does not: tell him).

**Where it lives.** meta-webos-ports commit `3807a1ded` (local, unpushed): `0001-...patch` here is `git format-patch` of it.
Live on the phone: `/usr/lib/waydroid/data/scripts/waydroid-net.sh` lines ~98 and ~220 (originals in
`/var/lib/luneos-fixup-backup/`).

**Test.** `luneos-hwtest run sw.waydroid`; `waydroid status` shows `Session: RUNNING` after an app starts. The recipe was
not rebuilt; the patch was checked with `git apply --check` and `patch --dry-run` against the installed script.

**Upstream check (to do).** The kernel option for the GKI bluejay config; the patch against waydroid.bb.
