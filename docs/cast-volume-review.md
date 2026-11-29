# Cast volume: notes for review (2026-11-28)

Covers pull requests #6 (by Jason Williams), #7, #8 and the one that adds this file. Decisions: D219 in
[`decision-log.md`](decision-log.md). Written by Claude (the author of #7 onward), for whoever reviews the work.

## What it should do

- While casting, the volume controls act on the device, not on this computer or phone.
- Nothing is sent until the device has said its volume.
- A new cast starts at 20% at most, or at the level last used on that device when that was lower. It only turns down.
  New songs sent to a device already playing keep the level.
- A Google Cast device that reports a **fixed** volume (a TV playing through a stereo) gets the level of the music
  stream instead: only quieter than the TV is set, and no starting limit.
- Phone keys move one point up to 20% and two points above.
- While a level is being changed it holds: one change is sent at a time (the newest), readings that were under way are
  dropped, and the device is believed again 3 s after it answers.
- Changes made on the device are picked up at the next status check, or at once if the device sends them unasked.

## Where the code is

| Part | Files |
|---|---|
| Phone | `CastVolume.kt` (rules and `VolumeState`), `CastHub.kt`, `CastService.kt`, `CastClient.kt`, `Dlna.kt` |
| Computer | `src/remote-volume.ts`, `src/play-on-tv.ts`, `src/player.ts`, `electron/googlecast.js`, `electron/dlna.js` |
| Tests | `CastVolumeTest.kt`, `src/remote-volume.test.ts`, `electron/googlecast.test.js`, `electron/dlna.test.js` |

## Tried by the owner on real devices

Only the phone, and earlier builds than the final one:

- Fixed-volume Samsung TV with an eARC stereo: slider and keys turn the music stream down and back up.
- A Samsung TV with its own volume: it jumped back up while being turned down (stale readings, seen in the phone's
  log). After the "level holds" change: "working better".

## Not tried on any device

- The last commit: the two-point steps, following changes made on the device, and forgetting an old stream level.
- Whether these TVs send their status unasked at all.
- Casting from the computer, in any of these builds.
- The 20% starting limit, the level across songs, volume keys with the phone locked, DLNA, and a Google TV with a
  soundbar.

## Weak points worth a reviewer's attention

- Google's [sender checklist](https://developers.google.com/cast/docs/design_checklist/sender) says a sender should
  never set a predefined volume. The 20% limit does (the owner's choice); it may matter for publishing.
- The living room stream at 10% sounded almost silent. How the TV turns a stream level into loudness is unknown, so no
  volume curve is applied.
- The computer's TV menu "Louder"/"Quieter" still move 10 points (the same checklist suggests 5 or fewer).
- The phone sends all devices' changes on one thread: a device that does not answer (10 s timeout) delays the others.
- A change still waiting is dropped when a new selection replaces the cast.
- DLNA assumes a 0 to 100 range, and sends an unmute after every change (two requests).
- No automated test reaches the Android `CastSession`, `DlnaTarget` or `CastHub`; CI does not build the Android app.
- A TV running the MediaVerse app, as a target, has no volume control.
- The computer disables its volume controls until the first status after new songs are sent to the same device.

## What was read for the design

Google's sender checklist (above); Music Assistant's
[`volume.py`](https://github.com/music-assistant/server/blob/dev/music_assistant/controllers/players/volume.py) (steps
from the last level asked for, steps that vary with level); pychromecast's
[`receiver.py`](https://github.com/home-assistant-libs/pychromecast/blob/master/pychromecast/controllers/receiver.py)
(follows the status the device sends); AndroidX
[`MediaRouteControllerDialog`](https://github.com/androidx/androidx/blob/androidx-main/mediarouter/mediarouter/src/main/java/androidx/mediarouter/app/MediaRouteControllerDialog.java)
(ignores updates while its slider is dragged; partly read). Ideas only; no code was copied.
