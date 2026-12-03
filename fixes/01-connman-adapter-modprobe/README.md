# 01 webos-connman-adapter restart loop

**Problem.** `webos-connman-adapter.service` restarted every 5 s for ever (793 times in 70 minutes). While it looped,
`luna://com.webos.service.connectionmanager/getStatus` answered `errorCode 4 "Connman service unavailable"`,
`location` logged "wifi service is not running" and LunaDownloadMgr logged a parse error every 5 s, although ConnMan was
connected and Wi-Fi worked from the kernel up.

**Cause.** The unit's `ExecStartPost` is `webos-connman-adapter.sh`, which does `modprobe cdc_ether` when the kernel has
`CONFIG_USB_NET_CDCETHER=m`. On a Halium GKI device the modules live in `/vendor_dlkm/lib/modules`, not
`/lib/modules/<version>`, so modprobe exits 1, systemd fails the unit and restarts it.

**Fix.** `modprobe cdc_ether || true` (loading a USB Ethernet driver is best effort).

**Where it lives.** meta-webos-ports, `meta-luneos/recipes-webos-ose/webos-connman-adapter/webos-connman-adapter/webos-connman-adapter.sh`
(a LuneOS-added file, not part of the adapter's own source), `PR` r25 -> r26. Patch: `0001-...patch`
(`git apply --check` passes on `bluejay/integration-2026-10-28`).

**Live (what is on the phone now).** `/lib/systemd/system/scripts/webos-connman-adapter.sh`, original in
`/var/lib/luneos-fixup-backup/webos-connman-adapter.sh.orig`:
```
sed -i 's|^    /sbin/modprobe cdc_ether$|    /sbin/modprobe cdc_ether \|\| true|' /lib/systemd/system/scripts/webos-connman-adapter.sh
systemctl restart webos-connman-adapter
```

**Test.** `luneos-hwtest run sys.restart_loops,wifi.webos` (both failed before). By hand:
`systemctl show webos-connman-adapter -p NRestarts` stays 0; `luna-send -n 1 -f luna://com.webos.service.connectionmanager/getStatus '{}'`
returns `wifi.state connected`.

**Better still (not done).** Load `usbnet` and `cdc_ether` from `/vendor_dlkm/lib/modules` with insmod so a USB Ethernet
dongle works; nothing here needs it yet. A global answer is a `modules.dep` for `/vendor_dlkm` (see 02's neighbours).

**Upstream check (to do, after the hardware works).** Is the script in webOS-ports/meta-webos-ports master (wrynose) the same?
