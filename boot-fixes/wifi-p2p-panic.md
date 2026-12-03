# An intermittent ~40s reboot is a Wi-Fi P2P kernel panic

Found 2026-09-11, fixed and verified. It fires on any image, including the plain
stable one, and has nothing to do with trusty, GSA, AoC or the audio HAL.

**Scope correction (tested the same night):** this was believed to be the reason
`boot-bluejay-luneos-tipcfirst.img` was unusable. It is not -- or rather, it is
only half. With the P2P panic fixed, that image *still* reboot-loops, on an
entirely different panic in the secure world. See "The audio image still fails"
at the end of this file.

## How it was found

Two earlier conclusions were wrong because the tests behind them were inert:

* **"pstore is empty, so it was a clean reset."** `/sys/fs/pstore` was never
  mounted. `mount -t pstore pstore /sys/fs/pstore` produces a 1.4 MB
  `console-ramoops-0` plus a 932 KB `pmsg-ramoops-0` from the previous boot.
* **"lmkd is ruled out."** The `init.disabled.rc` override never applied (same
  alphabetical/parse-order problem as the audio HAL test). lmkd is genuinely not
  the cause, but for a better reason: it sits in `restarting` on an image that
  has been up for hours without rebooting.

`/proc/bootconfig` also reports it directly:

    androidboot.bootreason = "kernel_panic"

and the bootloader block at the tail of `console-ramoops-0`:

    Reboot reason: 0xbaba - Kernel PANIC

## Root cause

    [40.658483][T11194] dhd_open: EXIT                         <- bring-up finished cleanly
    [40.701375][T11193] _wl_cfg80211_add_if : if name: p2p-dev-wlan0, wl_iftype:7
    [40.701418][T11193] wl_cfgp2p_add_p2p_disc_if : P2P interface registered
    [40.701433][T11193] _wl_cfg80211_add_if : Vif created. dev->ifindex:255
    [40.767605][T11193] Unable to handle kernel paging request at 0020000000000fcb
    [40.767643][T11193]   FSC = 0x04: level 0 translation fault
    [40.768407][T11193] pc : dhd_ioctl_entry_local+0x4c/0x208 [bcmdhd4389]
    [40.768750][T11193] lr : wldev_iovar_setbuf+0xa0/0xfc [bcmdhd4389]
    [40.768363][T11193] CPU: 4 PID: 11193 Comm: wpa_supplicant

`dhd_open` had fully exited 43 ms earlier, so this is **not** a race against the
firmware download. A `P2P_DEVICE` wdev has no `net_device` -- `dev->ifindex:255`
is a placeholder -- but `wldev_iovar_setbuf()` passes one to
`dhd_ioctl_entry_local()`, which dereferences it at +0x4c. Whether it faults
depends on what happens to be at that address, which is why the reboot loop
looked intermittent and why it appeared to "move" from 40s to 73s when the audio
HAL was stopped (that only changed boot timing).

`bcmdhd4389.ko` is a Google prebuilt (`google-modules/wlan/bcm4389`, built
2025-10-09), so there is no source fix available. The interface must not be
created.

The crashing process is LuneOS/ConnMan's `/usr/sbin/wpa_supplicant -u -s`, not
Android's `/vendor/bin/hw/wpa_supplicant` (pid 1054 in that boot; the faulting
pid was 11193, and Android's logcat buffer has no P2P activity at all).

## Why /etc/wpa_supplicant.conf never applied

`connman-conf/main.conf` carries `WpaSupplicantConfigFile=/etc/wpa_supplicant.conf`
with a comment saying LuneOS supplies its own config "for enabling the cli
interface on startup". **`WpaSupplicantConfigFile` is not a key connmand knows** --
the string does not occur in the binary. ConnMan only ever passes a `ConfigFile`
that wpa_supplicant already reported back to it (`config_file_table` in
`gsupplicant/supplicant.c` is populated from the interface's own property), and
`plugins/wifi.c` creates the interface without one. So a ConnMan-created
interface can never have a config file, and `/var/run/wpa_supplicant/` stays
empty -- the visible proof that the file is unread.

## Fix (verified on device)

1. `p2p_disabled=1` in `/etc/wpa_supplicant.conf` (+ `disabled=1` on the stray
   open-network block, which would otherwise auto-join open APs once the file is
   actually read). See `wpa_supplicant.conf.diff`.
2. `wpa-supplicant.env` -> `/var/systemd/system/env/wpa-supplicant.env`, so
   wpa_supplicant pre-creates wlan0 from that config. ConnMan calls
   `GetInterface` before `CreateInterface` and adopts it.
3. Blacklist `aware_nmi0` in ConnMan. Both are required: with only (1)+(2),
   ConnMan still managed the Wi-Fi Aware/NAN interface, `CreateInterface`-d it
   with no config, and *that* interface spawned the P2P device. It was also
   responsible for the endless `aware_nmi0: CTRL-EVENT-SCAN-FAILED ret=-22`.

Result: `iw dev` shows no `P2P-device` wdev, ConnMan reports
`Interfaces = [ wlan0 ]`, and a scan returns 26 networks.

## Where it belongs

* `aware_nmi0` blacklist -- LuneOS-wide, ConnMan should never manage a NAN
  interface. **Applied** to
  `meta-webos-ports/meta-luneos/recipes-connectivity/connman/connman-conf/main.conf`
  (original kept as `main.conf.orig-p2p`), along with a correction of the
  misleading `WpaSupplicantConfigFile` comment.
* `p2p_disabled=1` + the env file -- **device-specific, not yet in a layer.**
  meta-luneos deliberately builds wpa_supplicant with `CONFIG_P2P=y` and
  `CONFIG_WIFI_DISPLAY=y` for webOS Wi-Fi Direct/Miracast, and connman carries
  webOS P2P patches, so disabling P2P LuneOS-wide would be a real regression for
  devices whose driver survives it. This belongs in the bluejay device-config
  (Priority 1: create the bluejay MACHINE), or behind a per-machine knob in
  `wpa-supplicant_%.bbappend`. Live on the device now; **not** yet reproducible
  from a clean build.

## Unrelated bug noticed in passing

`wpa-supplicant_%.bbappend`'s `do_configure:append()` appends the webOS block
(`bss_max_count`, `manufacturer=LGE`, `model_name=webOS`, ...) to
`${WORKDIR}/wpa_supplicant.conf-sane` without truncating first, so re-running
`do_configure` duplicates it. The shipped `/etc/wpa_supplicant.conf` has the
block three times.


## The audio image still fails -- for a different reason

Flashed `boot-bluejay-luneos-tipcfirst.img` (byte-identical to
`boot-bluejay-luneos.img`; the pre-load is confirmed present in its ramdisk) onto
`boot_b` = `/dev/sda21` with the P2P fix live, and it still reboot-loops.

What works: `initrd: pre-loaded trusty-core.ko ahead of trusty-virtio` /
`pre-loaded trusty-ipc.ko ahead of trusty-virtio`, and repeated
`alsa: aoc_snd_card_probe` -- the ordering fix does what it was designed to do
and AoC does start coming up.

What kills it, at 39.71s:

    [39.688038][T143] Kernel panic - not syncing: trusty crashed
    [39.688047] trusty trusty: nop_work_func: SMC_SC_NOP 0 failed -11   (x7, one per CPU)
    CPU: 1 PID: 143 Comm: trusty-nop-1
      trusty_std_call_helper+0x334 / trusty_std_call32+0x8c
      nop_work_func+0xd8 / trusty_nop_thread+0x9c   [trusty_core]
    [39.707862] dbg_snapshot_do_dpm_policy: KP: trusty crashed

Triggering path, from the DSS dump:

    tipc_write_iter -> tipc_chan_queue_msg -> vds_queue_txbuf
      -> trusty_virtio_notify -> trusty_enqueue_nop

So Trusty itself (Project: slider, Build: 14060607, Built Sep 8 2025) dies while
servicing a tipc message, and the kernel's debug-snapshot DPM policy escalates
that to a panic. This is a secure-world failure, not a driver-ordering one.

Trusty's own reason is not in the console log -- the trusty-log panic notifier
printed only its version banner. Reading `/dev/trusty-log0` before the panic is
the next diagnostic step.

Possibly related, ~270ms earlier: `vendor.usb-gadget-hal`
(`/vendor/bin/hw/android.hardware.usb.gadget-service.gs101`) SIGABRTs repeatedly,
hits "exited 4 times before boot completed" and sets
`sys.init.updatable_crashing=1`. Unproven.

Full console log of the failing boot: `tipcfirst-panic-console.txt`.

### Recovery (staged on the device, no fastboot needed)

`boot_b` is `/dev/sda21`. Staged before the test and still present:

* `/userdata/boot-good.img` -- exact 64 MB dump of the working boot partition
* `/userdata/restore-boot.sh` -- `dd` it back, one command

A reboot-looping device still gives an adb window every cycle, so
`adb shell sh /userdata/restore-boot.sh` recovers it. That is how this test was
backed out; the device is back on the working image with Wi-Fi healthy.
