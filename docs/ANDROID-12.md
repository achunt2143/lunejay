# bluejay on an Android 12 base: what was different

[BOOT-FIXES.md](BOOT-FIXES.md) was written on a Halium 16 vendor with the 6.1 android14 GKI kernel. This page records
what it took to boot LuneOS on a Pixel 6a that stays on **Android 12** (build `SD2A.220601.002.B1`, bootloader
`bluejay-1.1-8419703`, **5.10** android12 kernel). The work was done with Herrie's debug kits, eight rounds, 2-3 Dec 2026.
The kits themselves are Herrie's; this page is the tester's side.

**State (2026-12-03, round 8):** boots to the launcher in about 3 minutes on the first boot. Camera, audio, sensors,
screen wake and adb work, and the UI is fast. Bluetooth works but can hang at start-up
([fixes/15](../fixes/15-bluebinder-startup-race/README.md)). Open: `ril-daemon` restarts (no SIM in the phone),
the vendor `dmd` aborts in `UsbAgent::Run`.

## Before anything: slots

A Pixel that was offered an Android 16 OTA may hold it **staged in the other slot**. Booting that slot once makes the
move to 16 permanent (new bootloader, anti-rollback). On the test phone Android 12 is in slot b, the staged 16 in slot a.

* Run `fastboot --set-active=b` (your Android 12 slot) before every attempt. It resets that slot's retry count to 3.
  Every failed boot of the slot costs a retry; at 0 the bootloader falls back to the other slot.
* `fastboot boot <img>` does not use a retry; a flashed boot that fails does.
* Keep the phone **unplugged while off**: on a cable it boots by itself and drains retries.
* `adb reboot bootloader` from the initramfs debug shell does a normal reboot (one retry gone).
* Don't `fastboot erase misc`.

## What broke, in the order it was found

| Round | Symptom | Cause | Fix | Android-12 specific? |
|---|---|---|---|---|
| 1-4 | Every attempt ends in Android 12's own init failing on LuneOS userdata; our `/init` never runs | The boot image's LuneOS ramdisk was **gzip** and came after the vendor's **LZ4** ramdisks. The 5.10 kernel's unpacker stops at the format change, so only the vendor ramdisk (with Android's `/init`) is unpacked | Repack the LuneOS ramdisk as **LZ4 legacy**, like the vendor ramdisks | Probably: the A16 kits boot with their packing; on this bootloader and kernel the mix fails |
| 5 | Same repack left `e2fsck` (and a terminfo file) as **0-byte files** | Repacking bug | Real `e2fsck`, `tune2fs`, `dumpe2fs` in the ramdisk (round 8) | No, packaging |
| 6 | LuneOS starts, then reboot: panic in `gpu_dvfs_kctx_init` (`mali_kbase`) | Same as BOOT-FIXES #5 (container PID namespace), but the Android 12 `mali_kbase.ko` is a different build, so the A16 byte signature does not match | Re-derived for this build: file offset `0x61f10`, `ldr w0,[x8]` (`b9400100`) to `mov w0,#1` (`52800020`); signature `080340f9130440f9000140b9793a52f9`. Shipped in the boot ramdisk as `/usr/lib/modules/mali_kbase.ko` | Bytes yes, mechanism no |
| 7 | Boots to First Use, but slow; camera, sensors (`sensorfwd` error -38), Bluetooth fail; Android services crash every 5 s | **userdata had no ext4 journal** and the round-6 panic hit while Android created its data directories: 716 checksum errors. With the empty `e2fsck` nothing was ever repaired, so installd, gatekeeperd, credstore, rild, GNSS and the EdgeTPU service crash-looped; the camera HAL needs EdgeTPU | New userdata **with a journal** and a working `e2fsck` that adds a journal if missing (round 8) | No. Any port: build userdata with `has_journal` |
| 7 | One CPU core pinned by PulseAudio after the AoC audio DSP crashed | LuneOS's `module-palm-policy` looped on a second `@palmaudio` connection when audiod reconnected after a PulseAudio restart (290,568 identical log lines in 7 minutes). Live workaround: `systemctl restart pulseaudio; systemctl restart audiod` | Herrie's palm-policy accept fix (meta-webos-ports, round 8) | No |
| 7 | Power key does not wake the screen | Mostly CPU starvation from the PulseAudio spin; worked on round 8. Seen once more on round 7 with the CPU idle after 2.5 h, so not fully closed | (watch) | Unknown |
| 7 | Bluetooth service waits forever | Wait script looks for `init.svc.*bluetooth`; the A12 vendor service is `bcmbtlinux-1.1` (same match as [fixes/04](../fixes/04-bluebinder-wait-post/README.md)). And no `/dev/vhci`: `hci_vhci.ko` is not shipped for 5.10 | bcmbt match in the wait script; kernel with `CONFIG_BT_HCIVHCI=y` (round 8) | The wait-script match is the same as on 16; the missing module is specific to this kernel |
| 7 | USB HAL (`android.hardware.usb@1.3`) SIGABRT every 5 s | LuneOS runs the USB gadget itself | Stubbed out (round 8). Side effect: vendor `dmd` aborts in `UsbAgent::Run` (`FORTIFY: FD_SET: file descriptor -1`) | Yes (HIDL USB HAL) |
| 8 | Bluetooth stuck at "initializing" on some boots | bluebinder startup race, then a HAL crash loop | [fixes/15](../fixes/15-bluebinder-startup-race/README.md); workaround `systemctl restart bluebinder` | bluebinder side: no |

## Android 12 HAL differences worth knowing

* Bluetooth is the **HIDL** `android.hardware.bluetooth@1.1` HAL (`bcmbtlinux`), not AIDL. bluebinder must be built for HIDL.
* Sensors are HIDL `android.hardware.sensors@2.1` (multihal). `sensorfwd` initializes against it once the data
  partition is healthy; the earlier -38 was a side effect of the corruption.
* Camera providers register as `android.hardware.camera.provider@2.4`..`2.7::ICameraProvider/internal/0`.

## adb into the running system

LuneOS's adbd needs `/var/usb-debugging-enabled` and `/var/luna/dev-mode-enabled`, and reads keys from
`/var/lib/adbd/adb_keys` (`/var` is `userdata/luneos-data/var` on `sda27`). Round 8's userdata prompts for authorization
on the screen. A userdata flash wipes any key you added by hand.

## Useful when debugging

* The phone's busybox has no `timeout` and no `paste`; `head` needs `-n N`.
* Android's logs: `lxc-attach -n android -- /system/bin/logcat -d`. Tombstones show up there as `F DEBUG` lines.
* `dmesg | grep e2fsck` shows the boot-time filesystem check result (round 8 and later).
* A USB 2 cable is fine for flashing: the 5.4 GB userdata took 98 s.
