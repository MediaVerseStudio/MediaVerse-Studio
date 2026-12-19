# Roadmap, priorities, and store plan

This document holds the active engineering priorities and ordered roadmap as of **2026-12-09 (D231)**.
`docs/outstanding.md` tracks detailed manual verification items; `docs/next-steps.md` is the session diary; `docs/decision-log.md` records dated architectural and product decisions. Follow [`../AGENTS.md`](../AGENTS.md) and verify status against live code, Git, and real devices rather than treating any older note as infallible.

## 0. Current status (2026-12-09)

| | |
|---|---|
| **Release & repo** | Version **`0.9.5` (beta)** (2026-12-18); public GitHub repository (`MediaVerseStudio/MediaVerse-Studio`, opened `2026-11-25`, `D200`), license `GPL-3.0-or-later`. `main` = tested releases, `develop` = integration/testing branch. Samsung TV App Store certification in progress with `v0.9.5` (`v0.9.4` was rejected, `D234`) (`App ID 3202612052690`); Google Play closed test active. |
| **Library policy** | **MP3-focused playback library** (LAME `-V0` default / `-b 320` CBR option) with optional lossless FLAC masters kept in a separate, un-scanned archive (`D227`). User-imported FLAC/M4A/WAV/OGG/Opus remain supported. |
| **What works today** | Windows desktop: CD ripping (`libcdio-paranoia` + AccurateRip + CTDB/MusicBrainz/gnudb/AcoustID), Fix tags with undo, Review hub, audio defect scan + silent-song re-rip list, Lyric AI (`w2v-bert` + Whisper + OCR), playback with EQ/crossfade/WASAPI switch, casting (TV app, DLNA, Google Cast), Jellyfin hub/library mode, and single-file setup installer. Android: Media3 player, Android Auto browse tree, per-output EQ, Cast/DLNA, TV share server, Wi-Fi/Jellyfin sync. Samsung TV: Tizen 7.0+ web player (tested on Tizen 9) with AVPlay OLED protection, spectrum/glow visuals, lyrics, and Jellyfin/PC/USB sources. |
| **Automated tests** | `web/app`: `npm test` (569 unit tests + `tsc --noEmit`), `npm run test:electron` (70 pass, 1 Windows symlink skip). Rust: `cargo fmt --all --check` and `cargo test --workspace` (Windows + Linux test workflow). **Gap:** CI does not yet build/test `apps/android` or `web/app` `tv:build`/`phone:build`, and `CarBrowseTest.kt` has a stale 2-button assertion. |

---

## 1. Current investigation & engineering priorities (2026-12-08)

### Priority 1: Google Play Store & Android Auto readiness (get off Developer Mode)
Goal: ship `studio.mediaverse.app` into a Google Play Closed Testing track (`12+` testers for `14` days, or Organization account) and Production so phones and cars no longer require USB debugging or Android Auto Unknown Sources.

1. **Remove `READ_MEDIA_IMAGES` policy blocker:** `AndroidManifest.xml` and `MainActivity.kt` request `READ_MEDIA_IMAGES` solely to load `cover.jpg`/`folder.jpg` from album folders. Google Play rejects non-gallery audio apps using this permission. Rely on embedded artwork, `MediaStore.Audio` album art, or explicit user folder picks (SAF), and update `mediaverse.studio/privacy.html` to match.
2. **Release `.aab` packaging & R8:** Add `bundleRelease` (`.aab`) support and upload-key signing to `tools/build-android.ps1` and `apps/android/app/build.gradle.kts`, and enable R8 (`isMinifyEnabled = true` + `proguard-rules.pro`). Note that phones running the sideloaded `.apk` must uninstall once before switching to the Play-signed build.
3. **Target SDK & on-demand `ACCESS_LOCAL_NETWORK`:** Verify Play Console's accepted `targetSdk` ceiling (`37` vs `36`) and stop requesting `ACCESS_LOCAL_NETWORK` in `MainActivity.onStart()` on launch—prompt only when the user opens casting or TV sharing.
4. **Manifest, provider & security hygiene:**
   - Replace `android:exported="true"` (`tools:ignore="ExportedContentProvider"`) on `ArtProvider` with `exported="false"` + `grantUriPermissions="true"` (or `MediaMetadata.artworkData` / explicit grants).
   - Address Play Console security scanner risks from global `<base-config cleartextTrafficPermitted="true" />` (`network_security_config.xml`) and the blank `TrustAllX509TrustManager` in `CastClient.kt`.
   - Add an adaptive launcher icon (`mipmap-anydpi-v26/ic_launcher.xml`).
5. **Android Auto UX & test fixes (`PlaybackService.kt`, `CarBrowseTest.kt`):**
   - Remove unconditional `setSessionActivity(open)` so car taps do not launch `MainActivity` on the phone / break split view.
   - Fix `Browse.playable()` duplicating the album name inside `.setArtist("${track.artist} · ${track.album}")`.
   - Fix custom button overflow (`SHUFFLE`, `REPEAT`, `FAVORITE`) and update `CarBrowseTest.kt` (`shuffleAndRepeatButtonsAreOfferedAndWork` expects 2 buttons instead of 3).
   - Expose Playlists and Smart Lists to `PlaybackService` (currently isolated in WebView `localStorage`), and handle empty-library UX cleanly for Play reviewers (plus demo/sample library instructions).
6. **In-app Privacy & Play Console forms:** Link `https://mediaverse.studio/privacy.html` inside Android `Settings > About`, complete Data Safety and `foregroundServiceType="mediaPlayback"` declarations (`PlaybackService` and `CastService`), and follow `docs/google-play-beta-testing-guide.md`.

### Priority 2: Sound quality, headroom & playback smoothness
Goal: eliminate car glitches/clipping, ensure consistent loudness without distortion, and give desktop users great sound without sacrificing DSP or visuals.

1. **Android & Android Auto audio quality (`PlaybackService.kt`, `OutputEq.kt`):**
   - Reproduce and measure car fuzziness/clipping on real hardware (wired vs wireless AA, EQ off vs on, matched safe volume, local file vs another player).
   - Fix `OutputEq.kt` clipping risk by adding pre-amp headroom / `DynamicsProcessing` peak limiting whenever EQ bands boost.
   - Fix `OutputEq.pick()` to query the active routed audio device (`AudioManager.getAudioDevicesForAttributes`) instead of static device-type ranking, and unregister its `AudioDeviceCallback` in `detach()`.
   - Add ReplayGain / volume levelling support to Android ExoPlayer (and TV).
2. **Standardize ReplayGain & add Desktop limiter (`levelling_tags.rs`, `audio-graph.ts`):**
   - Replace upward-only `-12 LUFS` ReplayGain tagging (`max(0, -12 - loudness)`, missing `REPLAYGAIN_REFERENCE_LOUDNESS`) with standard ReplayGain 2.0 (`-18 LUFS` reference with proper attenuation of hot masters + reference tag) and add a Web Audio peak limiter (`DynamicsCompressorNode` / headroom gain) before `ctx.destination` in `audio-graph.ts`.
3. **MP3 gapless headers & unified Desktop audio engine (`docs/playback-engine-plan.md`):**
   - Verify LAME 4.1 writes/preserves `Info`/`Xing` encoder delay and padding headers on `-V0` and `-b 320` encodes so gapless players can trim encoder silence cleanly.
   - Address the desktop split where `<audio>` + Web Audio buffers whole files in RAM (up to 600 MB) and lacks sample-exact MP3 gapless trimming while WASAPI exclusive (`native-output.ts`) disables EQ, levelling, crossfade, and visualizer. Evaluate consolidating desktop decoding, DSP, ReplayGain, gapless/crossfade, FFT telemetry, and WASAPI output into a unified Rust audio engine (requires owner approval before replacing `<audio>`).

4. **Android USB DAC bit-perfect output (after the Play Store closed test; owner approved 2026-12-17):**
   - Add an "Exclusive output (USB DAC)" switch, off by default, matching the PC's WASAPI exclusive option (D186; confirmed on the owner's external DAC 2026-12-17). Use Android 14+ `AudioManager.setPreferredMixerAttributes` with `AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT` for a routed `TYPE_USB_DEVICE`/`TYPE_USB_HEADSET`, checking `getSupportedMixerAttributes` first; ExoPlayer must output the file's own rate and depth (no resampling, no `OutputEq`, ReplayGain or speed while on; volume via the DAC or hardware keys).
   - Fall back to normal playback with the reason shown when the phone, Android version or DAC does not support it, or the DAC is unplugged mid-song. No custom USB driver (as USB Audio Player Pro uses).
   - Test on the owner's Pixel with the KM-HIFI-384KHZ DAC (44.1/16, 96/24, unplug mid-song, Android Auto handover). Google TV inherits the same code but is not a target (TV audio goes over HDMI); Samsung Tizen apps cannot choose a USB output, so no TV work.

### Priority 3: Lyrics everywhere & TV/Mobile visual performance
Goal: music should look great and show readable/singable lyrics on every screen without lag.

1. **Samsung TV glow-with-lyrics lag (`web/app/tv/main.ts`, `spectrum.ts`, `docs/tv-performance.md`):**
   - In Glow + Lyrics mode, `spectrum.ts` still downloads a second copy of each song, decodes full PCM (~55 MB RAM), and runs 38 FFT bands at 25–30 fps only to average bass energy into one glow value.
   - Measure real-TV CPU, memory, frame time, and song-start impact; optimize via glow-only analysis or PC/sidecar-precomputed compact spectrum envelopes and a low-power setting, while preserving `AVPlay` OLED screen-saver protection (`docs/tv-screen-saver.md`). Investigate the `Home`-key `AVPlay` freeze (`docs/outstanding.md`).
2. **Android WebView & Lyrics parity (`Lyrics.kt`, `MainActivity.kt`, `web/app/phone/main.ts`):**
   - Fix `Lyrics.kt` `MAX_TAG = 8 MB` limit so tracks with large embedded covers do not silently lose lyrics; add `.lrc` sidecar and LRCLIB online lookup/caching.
   - Fix `MainActivity.MediaPathHandler` hardcoding `"audio/mpeg"` for every format.
   - Replace full-file audio decoding in WebView (`startVisualizer()`) with ExoPlayer native `AudioProcessor` / `Visualizer` or precomputed peaks.
3. **Google Cast receiver & TV USB lyrics (`mediaverse.studio/cast/receiver.html`, `web/app/tv/tags.ts`):**
   - Publish custom Cast receiver `0E81A85C` so Chromecasts/Google TVs render lyrics and MediaVerse styling instead of falling back to `CC1AD845`. Align `receiver.html` color extraction (`paletteFromPixels`), line-stepping, and artwork framing with the TV app, and fix Cast volume checklist tensions (`cast-volume-review.md`).
   - Add `.lrc` sidecar and `.m4a`/`.ogg`/`.opus` tag reading to TV USB playback (`tv/tags.ts`).
4. **Desktop Lyrics & Lyric AI polish:**
   - Lift unnecessary `.mp3`-only UI restrictions on right-click Artwork and Lyrics editors (`library-view.ts`, `main.ts`) for user-imported non-MP3 files.
   - Build the in-app Lyric AI model manifest + SHA-256 downloader (`docs/lyric-models.md` Step 4), expose Whisper beam search / temperature fallback, evaluate 10% vs 15% doubtful-line threshold, validate the wrong-lyrics library check (`D152`), and remove DOM layout-thrashing loops in `now-playing.ts` `place()`.

### Priority 4: Guided onboarding, UI polish & cross-platform consistency
Goal: guide new users cleanly through setup (`docs/setup-wizard.md`), then make daily navigation fast, consistent, and responsive.

1. **Setup Wizard & progressive disclosure (`docs/setup-wizard.md`, `D218`):**
   - Implement the guided first-run Setup Wizard (language `en-GB`/`en-US` first, library type, music folder, Jellyfin connection wizard, theme colors, optional AI model downloads) and reusable `?` help popovers across Desktop and Android; ensure existing users aren't blocked.
2. **UI & behavior consistency cleanup:**
   - Unify Settings save behavior (`Settings > Lookups` explicit Save button vs instant auto-save elsewhere) and remove dead UI (`#review-panel-metadata`, disabled `.cast-preview`).
   - Expose `seek` and volume controls in Desktop "Play on TV app" (`play-on-tv.ts`), sync Jellyfin favorites/play counts on Desktop, and bring `ShareServer.kt` (playlists/flags) and `apps/jellyfin-plugin` profile endpoints into alignment across clients.
   - Add an Android Settings deep-link button when storage permissions are permanently denied.
3. **Architecture & UI responsiveness upgrades (evaluate with owner):**
   - Replace full-library JSON-lines snapshots (`Vec<TrackView>`) and redundant startup settings fetches with paginated SQLite IPC queries; consolidate the ~20+ ad-hoc JSON/JSONL files and frontend `localStorage` queues into `library.sqlite`.
   - Virtualize `artist-grid` and large track lists; replace 100 Hz / 120 ms polling timers (`player.ts`, `native-output.ts`) with pushed events / audio-clock scheduling; optimize stacked full-viewport CSS `filter` + `mix-blend-mode` + `blur` layers.
   - Evaluate migrating from imperative DOM (`main.ts` / `replaceChildren`) to a lightweight reactive UI framework (and native Jetpack Compose screens on Android) plus moving LAN sharing/Cast/DLNA/Jellyfin from Electron Node JS into shared Rust crates.

### Priority 5: Upstream monitoring & multiplatform CI (`docs/ci.md`)
- Add `apps/android` (`testDebugUnitTest`, `lint`, `assembleDebug`) and `web/app` (`tv:build`, `phone:build`) to GitHub Actions CI.
- Perform monthly/release upstream checks on Media3/ExoPlayer, Android Auto, Android System WebView, Electron/Chromium, Tizen SDK/runtimes, Rust, LAME, and `libcdio` (no Dependabot version-update or Renovate config is currently enabled).
- **Planned dependency upgrades (tracked 2026-12-17):**
  - Upgrade `ort` (`=2.0.0-rc.10` → `2.0.0-rc.15`, matching ONNX Runtime `1.31`) together with the downloadable ONNX Runtime DLL manifest in `crates/lyric-engine` and `crates/page-reader`.
  - Evaluate migrating `ureq` (`2.x` → `3.6.0`) in `apps/sidecar` and `crates/disc-metadata` while keeping Windows SChannel (`native-tls`) TLS behavior intact.

---

## 2. Ordered release & store milestones

1. **Android Play Store Closed Test (`0.9.3+`):** Finish Priority 1 blockers + Priority 2 `OutputEq` headroom/routing fixes -> upload signed `.aab` -> run 14-day closed test with 15–20 testers (or Organization account) -> submit for Production + Android Auto review.
2. **Cast & TV Performance Release:** Publish Cast receiver `0E81A85C`, land TV glow-with-lyrics optimizations + Home-key AVPlay fix, start Samsung TV Seller Office beta (`docs/beta-testing.md`).
3. **Desktop Quality & Onboarding Release:** Land `-18 LUFS` + limiter, Setup Wizard + `?` help, in-app Lyric AI model downloader, SignPath Windows code signing, clean-VM installer verification (`docs/installer.md`), and Microsoft Store MSIX investigation (`docs/distribution-plan.md`).
4. **Later Platforms:** Google TV leanback port (`docs/tv-apps.md`), Linux packaging (`docs/linux-plan.md`, `.github/workflows/linux.yml`), and iOS later.

---

## 3. Testing & library safety baseline

- **Automated checks before merge/PR:** `cargo fmt --all --check`, `cargo test --workspace`, and in `web/app` `npm test`, `npm run build`, `npm run tv:build`, `npm run phone:build`, `npm run test:electron`; in `apps/android` `.\gradlew.bat testDebugUnitTest`.
- **Real-device proof gates:** Never claim Android Auto, car audio quality, Samsung TV OLED/glow performance, Cast volume, or clean Windows installer fixes from emulators or unit tests alone—verify on real hardware and record measurements.
- **Library safety:** Back up real music libraries before bulk writes; run previews first; keep write operations journalled and recoverable.
