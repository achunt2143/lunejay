# 14 Cellular: everything up to the SIM is verified; the SIM test itself waits for a SIM

**State (2026-11-23):** no fix needed so far. The user has no SIM to put in right now and asked for everything except the full test. Nothing
below the SIM is known to be wrong; the SIM-dependent tests are written and skip themselves until a SIM is present (`cell.network`,
`cell.signal`, `cell.data`). They were written without a SIM, so their *logic* was checked on canned ofono-shaped input and the real connman
and telephony replies, not against a registered modem: look at their first real run.

## Verified without a SIM (`luneos-hwtest run cellular`: 7 pass, 1 warn, 3 skip, 1 manual)

| Layer | Evidence | Test |
|---|---|---|
| Modem firmware | ofono `/ril_0` Revision `g5123b-145971-251030-B-14356419` (the baseband build; Samsung S.LSI RIL 5400 V2.3, 2025-09-13) | `cell.baseband` |
| Radio daemons | in the container: `rild_exynos`, `cbd` (modem boot), `shared_modem_platform`, `vendor.google.radioext@1.0-service` running | `cell.radio` |
| Radio slots | `ofono-binder-wait.sh`: all slots registered (slot1, slot2); needs the host netns for the RIL, see fixes/02 | `cell.slots`, `cell.ofono` |
| ofono | `/ril_0` and `/ril_1` both Powered and Online; interfaces VoiceCallManager, **EuiccManager** (the eSIM), SimManager, CellInfo, SimInfo | `cell.modem` |
| RF | `logcat -b radio`: `OnServiceStateChanged(0 -> 14)` (LTE), `RIL_UNSOL_OEM_IMS_SUPPORT_SERVICE ... Emergency Call Available=1 RadioTech=14`: the modem finds an LTE network and is in limited service | (log only: logcat rotates, so not a test) |
| webOS telephony | `powerQuery` -> `powerState: on`; `simStatusQuery` -> `siminvalid`; `simListQuery` -> `/ril_0` "SIM 1", present false; `networkStatusQuery` -> `noservice`, 0 bars (the Settings page shows it waiting for a SIM) | `cell.telephony` |
| APN data | `/usr/share/ofono/provision.db`, `/usr/share/mobile-broadband-provider-info/apns-conf.xml`, `main.conf` `AutoSelectDataSim=once`; ofono 2.19 has provisioning built in, connman 2.0 has the ofono plugin built in | `cell.provision` |
| Config | generated `binder.conf`: two slots, `radioInterface = 1.4`, `technologies = gsm,umts,lte`; `ril_subscription.conf`: both slots | |

Seen and harmless: four `getPreferredNetworkTypeBitmap error 1` lines from ofono at start-up (the radio answers RADIO_NOT_AVAILABLE
while there is no SIM; not a loop), and `RILC-HIDL: getDataRegistrationStateResponse_1_5: mRadioResponseV1_5 == NULL` (the RIL offers a 1.5
response object, ofono binds 1.4).

## What to expect once a SIM goes in (honest limits)

* **Voice and SMS depend on the carrier.** The radio is bound as IRadio **1.4** (device-config picks it on purpose: "IRadio 1.6 advertised,
  using 1.4"), so gsm/umts/lte only, **no 5G**. There is no IMS stack in this container (Halium has no `system_server`, so no Android
  ImsService): the RIL itself reports `VoLTE Available=0`. Where the carrier has switched off 2G/3G and needs VoLTE (most of the US),
  expect registration and mobile data over LTE to work but voice, and possibly SMS, not to. Where 2G/3G or circuit-switched fallback
  still exists (much of Europe, Asia), calls and SMS can work. Which one this is depends on the SIM, not on the port.
* ofono creates `NetworkRegistration`, `RadioSettings`, `MessageManager` and `ConnectionManager` only once a SIM is there, and connman
  lists a `cellular` technology only then. Both are absent now, by design.
* eSIM: `EuiccManager` is exposed, but nothing here downloads profiles (no LPA, no carrier QR flow); a physical SIM is the way to test.
* Emergency calls were never tested and must not be.

## First-SIM checklist

1. Power off, put the SIM in the nano-SIM tray, boot. Unlock the PIN when webOS asks (`pin1Verify` in the telephony service).
2. `adb shell luneos-hwtest run cellular`: expect `cell.sim` pass (the slot), `cell.network` registered or roaming with a technology and a
   name, `cell.signal` 1+ bars, `cell.data` attached=true (and a connman `cellular` technology).
3. Mobile data: the default APN comes from `provision.db` by MCC/MNC; if the carrier is not in it, set the APN by hand in Settings.
   Check with `busctl --system call org.ofono /ril_0 org.ofono.ConnectionManager GetContexts` (contexts, `Active`, `Settings`).
4. Voice and SMS by hand from the app (`cell.call`); nothing in the suite places a call or sends an SMS, ever.
5. If something fails, collect: `journalctl -b -u ofono`, `lxc-attach -n android -- /system/bin/logcat -b radio -d`, and the output of
   `luneos-hwtest run cellular`. Never paste the IMEI (`Serial`), IMSI or ICCID: the tests read `Present`, `Powered`, `Online`, `Status`,
   `Technology`, `Name`, `Attached` and the baseband revision only.

## Upstream check (to do, after all hardware works)

* Nothing carried for cellular. If the first SIM shows a problem, it gets its own entry here.
