# 12 Power: what keeps a bench phone awake, and what does not

**State (2026-11-23):** documented, nothing changed. These are policies of a bench phone, not faults of the port.

## Findings (2026-11-23 integration check)

* **Deep suspend works.** `echo mem > /sys/power/state` with an RTC wake alarm succeeds (`suspend_stats` success) - but only with the
  display off: the `fts` touch driver's `fts_pm_suspend` returns -EBUSY ("touch bus is in use", `bus_refmask 0x1`) while the screen is on.
  The normal flow (display off first, as `sleepd` does) is not affected.
* **Why a bench phone never suspends by itself**, in addition:
  1. `/etc/default/sleepd.conf`: `suspend_with_charger = false` - with a charger or USB attached `sleepd` never suspends. Right for a
     desk, irrelevant in the field.
  2. The adb wrapper holds the wake lock `luneos-adb` while USB debugging is on (`cat /sys/power/wake_lock`). `pm.wakelocks` warns about
     exactly this and nothing else.
* **Measured:** overnight on USB the battery fell 89% -> 34% in 13 h (~4%/h), screen off but awake. Not representative of the field.

## How to measure the real idle drain

Unplug the cable and keep adb off (both locks above go away), leave the phone with the display off for a known time, then read
`/sys/class/power_supply/battery/capacity` (and `charge_counter`) over a new adb session, or log it from a service before you
unplug. A short check without waiting: `luneos-hwtest run pm.suspend --risky` (RTC wake after a few seconds; run it as a systemd-run
unit because adb drops during suspend).

## Tests

`pm.governor`, `pm.sleepd`, `pm.wakelocks` (warns on `luneos-adb`, passes on empty), `pm.suspend` (risk `suspend`).

## Options if a different policy is wanted (not applied)

* Allow suspend on a charger for bench use: `suspend_with_charger = true` in a bluejay adaptation drop-in for `/etc/default/sleepd.conf`;
  the file is shared by all devices, so it would be a `sparse/` bind mount, as for sensorfw (see 11).
* Make adb not hold the system awake: change the wrapper that takes `luneos-adb` (belongs to the image, not this port).
