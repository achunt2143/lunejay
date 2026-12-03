# 15 Bluetooth sticks at "initializing": bluebinder startup race, then a HAL crash loop

**State (2026-12-03):** diagnosed on the Android 12 base (Herrie's round-8 kit), workaround known, **no patch yet**.
Seen on 1 of 2 boots. Not yet looked for on the Android 16 base, but the bluebinder side does not depend on the
Android version, so it may explain some of the "flaky Bluetooth" reports there.

**Problem.** Settings shows Bluetooth stuck at "initializing". `hciconfig hci0` stays `DOWN`. The bluebinder journal
repeats every ~5 s:

    bluebinder: Turning bluetooth off
    bluebinder: ERROR: close reply: (nil), 2
    bluebinder: Remote has died, trying to reconnect...

and the vendor HAL (`android.hardware.bluetooth@1.1-service.bcmbtlinux`) dies with SIGABRT each time.

**Cause.** Two bugs in a row:

1. Right after `Successfully initialized vhci bluetooth`, the HAL sends a packet before bluetoothd has brought `hci0`
   up. The kernel's `hci_recv_frame()` refuses frames for an hdev that is neither `HCI_UP` nor `HCI_INIT` and returns
   `-ENXIO`, so bluebinder logs `Writing packet from HAL to vhci device failed: No such device or address`, and it
   **treats that write error as the HAL having died**.
2. On "reconnect" bluebinder first calls `close()` on the HAL. The HAL was restarted and never got `initialize()`, so
   `BluetoothHci::close()` calls an empty `std::function` and aborts
   (`std::__throw_bad_function_call` from `BluetoothHci::close()+524`). bluebinder sees the dead reply, reconnects,
   calls `close()` again: a loop that never ends.

Tombstone excerpt (logcat in the container):

    #01 pc ...12854  /vendor/bin/hw/android.hardware.bluetooth@1.1-service.bcmbtlinux (std::__1::__throw_bad_function_call()+8)
    #02 pc ...167e0  /vendor/bin/hw/android.hardware.bluetooth@1.1-service.bcmbtlinux (android::hardware::bluetooth::V1_1::bcmbtlinux::BluetoothHci::close()+524)

**Fix (proposed, for bluebinder).**

* A failed HAL-to-vhci write with `ENXIO` means "host side not up yet", not "HAL died": drop (or queue) the packet and
  carry on.
* Track whether this HAL instance was initialized, and don't call `close()` on one that wasn't; after the HAL
  restarts, go straight to `initialize()`.

Either change alone breaks the loop. The first one avoids the spurious reconnect altogether.

**Workaround (live).** `systemctl restart bluebinder`. On a fresh start the race usually goes the right way:
`hci0` comes `UP RUNNING` and a scan finds devices.

**Test.** `luneos-hwtest run bluetooth` (hci0 UP RUNNING, scan finds devices), and
`journalctl -b -u bluebinder | grep -c "close reply"` should be 0. Repeat over several boots: the race does not hit
every boot.

**Evidence.** Pixel 6a on Android 12 SD2A.220601.002.B1, Herrie's round-8 debug kit, 3 Dec 2026: first boot hung as
above (14:10), `systemctl restart bluebinder` fixed it (14:17), the second boot came up clean by itself (14:20).
