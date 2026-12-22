# How we got a Pixel 6a fingerprint reader back from the dead

Written 2026-12-22. Phone: Pixel 6a (`bluejay`, Tensor GS101), unlocked bootloader.
Status: **working in LuneOS and on rooted stock Android** (Android 16 vendor, build BP4A.251205.006), including after a restart.

## The short version

Porting LuneOS to this phone broke its fingerprint reader. The sensor was fine. What broke was one 8 MB encrypted file, "the
vault", where the phone's secure system (Trusty) keeps the sensor's calibration. Trusty also keeps a tiny record of the vault's
latest state in a chip area that nothing else can write. We put an old copy of the vault back after Trusty had moved on, so
the two no longer matched, and Trusty refused the vault from then on.

Google's calibration tool, a factory reset and a full reflash can't fix that. What did: **the right version of the vault was still sitting
in deleted space on the phone.** We found it, rebuilt the file, tested it safely, and the reader works again,
first on stock Android and then in LuneOS.

If you only take three things from this page:

1. **Back up `/mnt/vendor/persist` before you flash anything**, and never move, empty or replace `/mnt/vendor/persist/ss/0`.
2. If you must replace it, **copy the current one off the phone first**. The "broken" file may be the only right one.
3. If it's already broken, **stop writing to the persist partition and take an image of it now**. The lost version may still be there.

## Who

- **The phone's owner**: did the port, made the decisions, handled the phone, and suggested looking for "stale bits" in deleted
  space. That idea is what worked.
- **Claude** (AI, running in Claude Code): did the analysis, scripts and tests. It also made the mistake on December 21 that most
  likely caused the final break. That's in the timeline.

## What and where

| Thing | Where | What it does |
|---|---|---|
| The vault ("tdp") | `/mnt/vendor/persist/ss/0`, 8,345,600 bytes | Fingerprint **calibration**. Never recreated by this firmware |
| The everyday store ("td") | `/data/vendor/ss/0` | **Enrolled fingerprints**. Recreated when needed |
| The record | RPMB, a protected area of the storage chip | Says which version of each store is the latest. Only Trusty can write it |
| `storageproxyd` | a normal Android service | Carries Trusty's reads and writes to those files |
| Google's signed calibration | `mfg_data` partition | Source data. It still has to be stored in the vault to be used |

The vault is a tree of 2,048-byte encrypted blocks. Each block holds a check value for the blocks under it, and the record in RPMB
holds the check value for the top. So one wrong block at the top makes everything below it unreachable. Here that was **block 1810**.

Nobody can forge a block, because the keys never leave the secure system. The file has to be the *right version*, bit for bit.

## Is this your problem?

    adb shell "su -c 'logcat -d -b all | grep -E \"mac mismatch|fs tdp\"; getprop vendor.gf.cali.state'"

You need root for both. This page fits if you see `block_cache_load_entry: block NNNN, mac mismatch` again and again for the
same block, the calibration state is `0`, and enrolling stops with `GF_ERROR_CALIBRATION_NOT_READY`. (`vendor.gf.cali.state` reads as empty
without root, which fooled us once.)

## When: what happened

| Date (2026) | What happened | Why it matters |
|---|---|---|
| Sep 10-11 | LuneOS restarted over and over: Trusty was crashing. We moved the vault aside and the phone became stable | It looked like the file was bad. It wasn't |
| Oct 30 | September's vault put back for one boot. Trusty rewrote 241 of its 4,075 blocks, then crashed. We kept that copy | This "October" copy was probably the valid one from then on |
| Nov 22-23 | Fingerprint traced to block 1810. Google's calibration tool ran, and its signature check passed | Calibration landed in `mfg_data`, but couldn't be stored in the vault |
| Dec 21, 09:15 | October's copy put back. Trusty most likely accepted it, moved it on to a **third version**, and crashed after 31 seconds | The record now pointed at the third version |
| Dec 21, 09:19 | **The mistake:** September's copy was written over it without saving or checking the current file | The only matching file was now deleted |
| Dec 22, 14:29 | Persist partition imaged and searched. 83 unknown blocks found in deleted space, block 1810 among them | The third version |
| Dec 22, 14:43 | Test boot: Trusty accepts the recovered block 1810 | Rejections went from 37 to 0 |
| Dec 22, 14:49 | Test boot with the whole rebuilt vault | Calibration loads for the first time |
| Dec 22, 14:56 | One finger enrolled, 3 of 3 matches | It works |
| Dec 22, 15:02 | Still works after a restart | Backed up straight away |
| Dec 22, 15:12 | Test boot with September's version of the last three blocks | All three refused. Working vault restored |
| Dec 22, 15:56 | LuneOS flashed with the crash fix added, first boot | No crash, vault unchanged, calibration loads |
| Dec 22, 15:59 | Finger enrolled in LuneOS: 20 steps in about 30 seconds | 2 of 2 matches, and 2 of 2 tries with a wrong finger refused |
| Dec 22, 16:04 | Unlocks LuneOS after a restart, first touch, about a quarter of a second | Done |

The order of events on December 21 is worked out from timestamps and from what we found afterwards. The fit is strong, but nobody
was watching the file at the time.

## Why it broke: the crash behind it all

The phone's vendor startup file (`init.gs101.rc`) starts `storageproxyd` early, then restarts it a little later. On stock Android nothing is
using secure storage yet, so that's harmless. In LuneOS, Android runs in a container and starts in a different order: by the time
of the restart (about 23.5 s), the key storage and fingerprint services are already up (18.5 to 19.6 s).

So the service is killed while Trusty is in the middle of using it. Trusty hits
`Assert fail: !block_cache_entry_data_is_dirty(entry)` in `block_get_cleared_super`, stops, and takes the whole phone down.

We tested this both ways. With the restart removed, the same "bad" vault sat in place with no crash. **The file was never the cause.** Moving it aside
only hid the crash, and started the chain that broke the reader.

## How we fixed it, step by step

The tools are in this folder. **Everything here only works with files from the same phone.** Another phone's vault can't work.

### 1. Stop, and take an image

Anything written to persist can overwrite what you're looking for. Take the image before you experiment:

    adb exec-out "su -c 'dd if=/dev/block/by-name/persist bs=1M 2>/dev/null'" > persist.img
    adb exec-out "su -c 'cat /mnt/vendor/persist/ss/0'" > vault-live

Keep them private. They're specific to your phone, and the partition can hold other personal device data.

### 2. Search deleted space

You can't read the contents, but you don't need to. Most blocks are the same in every version, so an old deleted copy shows up as a long run
of blocks you recognize. Any block *inside* such a run that you **don't** recognize comes from a version you don't have.

    python3 find-old-blocks.py persist.img vault-live older-copy

The line that mattered for us:

    disk 28710-29699  file blocks 1056-2045  unknown inside: 83 (1626-1811)

Everything else in the image matched copies we already had. The same search on seven older or newer images found nothing new.

### 3. Rebuild

Take the closest older copy and put the unknown blocks in at their places:

    python3 find-old-blocks.py persist.img vault-live older-copy --rebuild older-copy vault-rebuilt

### 4. Test it safely

Rules we followed on every test:

- Trusty reads the vault **once, at startup**, and then answers from memory. Swapping the file on a running phone proves nothing (our
  first test was worthless for this reason).
- Swap it early in startup, for **one** boot, with a script that puts the original back by itself. `post-fs-data-guard.sh` (runs at about 3 s; stock
  Trusty opens the vault at about 7 s) and `service-restore.sh` do this through Magisk. If the phone crashes, the next boot restores the original.
- **If Trusty changed the file, don't put the old one back.** The scripts stop and keep it.
- Write in place (`dd conv=notrunc`), so the file keeps its owner and security label.
- Rehearse the scripts on dummy files first.
- Follow each test with a control boot using the old file. The old error should come back. If it doesn't, the test proved nothing.

Test A used a file that was blank except for block 1810. If that block is right, Trusty stops complaining about it and moves on to
the next ones. It did.

Test B used the full rebuilt file with **block 1811 blanked on purpose**. That block appears to be Trusty's list of free space. Without it, Trusty could
read the calibration, but every attempt to save was refused, so the vault and its record stayed in step.

| Boot | Block 1810 rejected | Calibration state |
|---|---|---|
| Old vault | 37 times | 0 |
| Test A: only block 1810 | 0 | not ready, as expected |
| Test B: rebuilt vault | 0 | **1** |
| Old vault again | 37 times | 0 |

### 5. Install, enroll, back up

Install the vault from test B with the same crash guard, check the state is `1`, then enroll a finger in Android's settings. Then back up the
vault, the persist partition and `mfg_data`, in two places.

## What didn't work, so you can skip it

- **Google's calibration tool.** It writes signed calibration to `mfg_data`, which is useful if yours is empty. It can't repair the vault.
- **Factory reset or reflashing.** Neither touches the vault or its record.
- **An empty vault file, or deleting it.** This firmware recreates the everyday store but never this one.
- **Either old copy.** Close isn't enough. It has to be the exact version.
- **Older and newer firmware.** We compared several. None had a reset for this store.

## What's still not perfect

- **Three blocks are still wrong** (10, 15 and 44). Trusty refused both
  older versions we have, and the right ones aren't in any of our eight partition images. They hold one sensor
  baseline, its backup, and the backup of one settings file. The reader works without them.
- With block 1811 blank, the sensor **can't save its small ongoing adjustments**. We don't know yet if that matters over months.
- At startup Trusty still logs `block 1811, mac mismatch` and `Backing file probe failed, fs is corrupted`. That's the block we blanked, and
  the reader works anyway.
- The LuneOS test is a handful of unlocks on one phone over one afternoon. It isn't a long-term or security test.

## How not to break it: the LuneOS fix

In `meta-webos-ports`, recipe `bluejay-trusty-storage-fixup`, commit [6e830955e](https://github.com/achunt2143/meta-webos-ports/commit/6e830955e):

- `56-bluejay-trusty-storage`, a new script that runs just before the Android container starts. It gives the container a copy of `init.gs101.rc`
  with `restart storageproxyd` changed to `start storageproxyd`, which does nothing if it's already running. It also creates the folders
  that the restart used to make up for. The vendor partition isn't changed.
- `bluejay-trusty-storage-fixup.sh` no longer touches the vault at all. It used to list it.

Tested on the phone on December 22: on both LuneOS boots the script made the change, `storageproxyd` kept running, Trusty didn't crash
and the vault stayed bit for bit the same. It also passes 17 checks on dummy files in three shells.

**Check an image before you flash it onto a phone with a working vault.** Two separate things can be wrong with it:

- It moves or replaces the vault. Images built from our own branches before December 22, 2026 can still carry the old script that does this.
  The ready-made December 20 test kit (`bluejay_20261220_a16-8`) doesn't.
- It has no fix for the restart. That kit doesn't have one, so we added ours.

### Adding the fix to a ready-made image

You don't need to rebuild LuneOS. `add-hook-to-image.py` puts the script into a copy of the `userdata` image and checks the result:

    python3 add-hook-to-image.py userdata.img 56-bluejay-trusty-storage userdata-fixed.img

Get `56-bluejay-trusty-storage` from the commit above. The image has to have the folder `/var/lib/lxc/android/pre-start.d`, and the tool stops if it
doesn't. Then flash the new file in place of the kit's own `userdata` image. **Flashing it erases everything on userdata**, including your enrolled fingers.
The vault isn't on userdata, so it stays.

After the first boot, check that it ran:

    adb shell "dmesg | grep bluejay-trusty-storage; getprop vendor.gf.cali.state"

You want `storageproxyd restart removed` and `1`. Then set a PIN under Screen Lock in LuneOS's settings, and add a finger under Fingerprint.

Other Tensor phones use similar startup files, so check yours for `restart storageproxyd` if you run Android in a container.

## Please don't share

Vault files, persist or `mfg_data` images, RPMB logs, serial numbers. They're tied to one phone, no use to anyone else, and may hold
private data. The method and the scripts here are fine to share.
