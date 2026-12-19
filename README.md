# MediaVerse Studio

A free, open-source music library and player for people who still own CDs, and for everyone who wants their collection, with its covers and lyrics, on every screen in the house. It rips discs accurately (verified against AccurateRip), keeps an optional lossless FLAC archive, makes high-quality MP3s for everyday listening, and plays them with album artwork and lyrics together.

**Website and beta sign-up: [mediaverse.studio](https://mediaverse.studio)**

| Platform | State (0.9.5 beta, 2026-12-18) |
|---|---|
| **Windows 11** | The full program: rip, fix tags, covers and lyrics (with the Lyric AI), library, playback, playlists, casting. **Public beta: the installer is on the [Releases page](../../releases)** |
| **Android** | Playback app with Android Auto and casting; keeps the music you choose from your Jellyfin server or your computer on the phone, in step both ways, and sends new music back. **Public beta: an `.apk` is on the Releases page** (install it directly; Google Play comes after its closed test) |
| **Samsung TVs** (Tizen) | An app for the remote that plays from your PC, a Jellyfin server, a USB drive, or the built-in offline sample library. **In Samsung TV App Store certification (`v0.9.5`)**; needs Tizen 7.0 or later; you can also build and sign it yourself for your own TV (`docs/tv-apps.md`) |
| **Google TV** | Next: the Android app laid out for the TV and its remote |
| **Linux** | In development: test builds for Ubuntu 24.04 (`docs/linux-plan.md`) |
| **Stores** | **Samsung TV App Store** (`v0.9.5` in certification), **Google Play** (closed test active), and **Microsoft Store** (planned; `docs/beta-testing.md`) |

The Windows installer is not signed yet (code signing for free software needs a public repository first), so Windows SmartScreen says "Windows protected your PC": choose **More info**, then **Run anyway**. Each release has a `.sha256.txt` file to check the download and the matching source bundle (parts of the program are GPL or LGPL, so the source is offered with it).

**Jellyfin** is built in: the PC, the phone and the TV sign in to your own Jellyfin server with a code, and the server becomes the shared home for playlists and for songs you flag on any device. The PC can use the server's shared folder as its music folder (everything works, Jellyfin only rescans) or the server alone as its library (play and cast only). **Casting** works to TVs running the app, Google Cast devices and DLNA renderers, from a folder or from the server.

> **Status (0.9.5 beta, 2026-12-18):** Samsung TV App Store certification (`v0.9.5`, App ID `3202612052690`) with Samsung certification hardening (Return-key exit modal, `webapis.network` offline recovery, background audio teardown, offline Sample Library for QA), long-track TV OOM crash fix, unified circular transport controls on TV and Desktop, Google Play & Android Auto closed test, `-18 LUFS` ReplayGain loudness normalization with limiter protection, Android `.lrc`/LRCLIB lyrics & zero-decode live visualizer, non-MP3 cover/lyrics editing on Desktop, the 7-step Setup Wizard, and Cast receiver/TLS fixes. Back up your music before using tools that change files (most have an undo). Working on Windows: drive setup and
> calibration, secure ripping with AccurateRip, FLAC archive, LAME MP3 copies with tags, cover art and lyrics, MusicBrainz/gnudb/Discogs lookup, the library with tag editing, repair and review pages and a library organiser, playlists (also rule-based ones),
> playback with Now Playing, time-stamped lyrics, gapless and crossfade, a ten-band equalizer, `-18 LUFS` ReplayGain loudness normalization with limiter protection (optionally written into the files as ReplayGain tags, with undo), optional exclusive (WASAPI) output and a mini player,
> casting, a single-file installer, the **Lyric AI** (finds, checks and times lyrics by listening, drafts lyrics for songs nobody has; AI models are separate, optional downloads), a lyrics editor with AI-assisted timing, an audio defect scan that also finds silent songs
> with a re-rip list, and the Jellyfin integration. The Samsung TV app and the Android app remember what was playing. **The plan (roadmap, testing, what is next) is [`docs/roadmap.md`](docs/roadmap.md);** the beta plan is
> [`docs/beta-testing.md`](docs/beta-testing.md); see also [`docs/next-steps.md`](docs/next-steps.md) and [`docs/decision-log.md`](docs/decision-log.md) (why each choice was made).

## Help test it

MediaVerse Studio is looking for beta testers on Windows 11, Android, Samsung TVs, Google TV and Chromecast, with or without a Jellyfin server, and Linux users for when that build exists. Install the beta from the Releases page and tell us what you find; the project gets what it needs to reach the stores (`docs/beta-testing.md` explains why and how). Please post questions, problems and ideas on the [issue board](../../issues/new/choose) (templates for a bug, beta feedback and an idea) rather than by e-mail, so others can see and help. Vulnerabilities go through GitHub's private reporting described in [`SECURITY.md`](SECURITY.md).
---

## For AI agents and contributors

> Read [`AGENTS.md`](AGENTS.md) and the [`Guiding Documents`](Guiding%20Documents/) before implementing
> anything. Evaluate dependencies and services for provenance, licensing and risk as described there;
> escalate material or unresolved questions, and retain the native source approval gate.

1. [`AGENTS.md`](AGENTS.md): project rules
2. [`Project Brief`](Guiding%20Documents/MediaVerse%20Studio%20-%20Project%20Brief.md): scope, boundaries, status
3. [`Windows CD Ripping and MP3 Policy`](Guiding%20Documents/Windows%20CD%20Ripping%20and%20MP3%20Policy.md): extraction, verification, LAME settings
4. [`Playback, Casting, and Platform Architecture`](Guiding%20Documents/Playback%2C%20Casting%2C%20and%20Platform%20Architecture.md): shell, playback, casting, Android
5. [`Third-Party Software and Licensing`](Guiding%20Documents/Third-Party%20Software%20and%20Licensing.md): what is used, rejected, or reference only
6. [`Navidrome Tagging Compatibility`](Guiding%20Documents/Navidrome%20Tagging%20Compatibility.md): tagging rules
7. [`Feature Roadmap and Reference Review`](Guiding%20Documents/Feature%20Roadmap%20and%20Reference%20Review.md): inspirations and what comes next
8. [`docs/roadmap.md`](docs/roadmap.md): the plan (roadmap, testing, going public); [`docs/README.md`](docs/README.md) lists every document
9. [`docs/architecture/`](docs/architecture/): ADRs 0001 to 0009

---

## Tech stack

| Area | Choice |
|---|---|
| Platforms | Windows 11 first; Android and Samsung TV apps built; Google TV next; Linux in development (`docs/linux-plan.md`); stores planned (`docs/beta-testing.md`); iOS later |
| Shell | Electron (D1), with an allowlisted IPC bridge |
| Core | Rust, reached through a JSON-lines sidecar process (ADR 0003) |
| Front end | TypeScript and Vite, plain DOM, no UI framework |
| Library data | SQLite (bundled), plus small JSON files for settings, history, flags and pins |
| CD reading | libcdio + libcdio-paranoia in a separate CD helper process (D4, ADR 0007) |
| Verification | AccurateRip v1 and v2 checksums with per-drive offset calibration (ADR 0004) |
| Lossless archive | FLAC via flacenc, decoded back with claxon and checked against Xiph's reference decoder |
| MP3 | LAME 4.1 (`-V0` default, `-b 320` optional), decoded back with nanomp3 |
| Disc lookup | MusicBrainz and gnudb; cover art from the Cover Art Archive (ADR 0006) |
| Lyrics | Tags, then a `.lrc` file, then LRCLIB (D28, D29); the Lyric AI (D127 to D142) listens to songs with ONNX models (music-lyrics CTC reader, Whisper for drafts), downloaded separately (`docs/lyric-models.md`) |
| Casting | Google Cast, DLNA and the Samsung/Tizen TV app as separate adapters (built, D76 to D80) |

## CD ripping in one paragraph

"Near-lossless" here means bit-perfect PCM extraction before any lossy encoding, where the disc and drive permit it. Each track is read securely, corrected for the drive's offset, and compared with AccurateRip; the result (matched, no match, unavailable) is reported honestly. The verified audio becomes an optional FLAC master in a separate archive folder and an MP3 in the music library. An MP3 is lossy and is never described as bit-perfect. Full policy: the ripping guide above.

---

## Repository layout

```text
.
├── AGENTS.md, CONTRIBUTING.md, LICENSE, TRADEMARKS.md, THIRD_PARTY_NOTICES.md
├── Guiding Documents/     Product, ripping, platform, licensing and tagging guidance
├── docs/                  Decision log, next steps, ADRs, design notes, CI, installer, release checklist
├── apps/
│   ├── sidecar/           Rust process the Electron shell talks to (jobs, settings, library services)
│   ├── cd-helper/         Native CD reader (libcdio, GNU target)
│   ├── android/           Android playback app (Kotlin)
│   └── installer-stub/    Self-extracting setup program for test builds
├── crates/
│   ├── domain/            Portable entities, IDs, value types, errors
│   ├── application/       Use cases and port traits
│   ├── host/              Library state and command dispatch used by the sidecar
│   ├── ripper/            Drive profiles, calibration, FLAC/MP3/ID3/LRC writers and checkers, defect scan
│   ├── accuraterip/       Checksums, disc IDs, database parsing, offset search
│   ├── disc-metadata/     MusicBrainz, CDDB/gnudb, settings, rate limits
│   ├── lyric-ai/          Lyric AI logic: text, alignment, identity by fit (pure, no models)
│   ├── lyric-engine/      Lyric AI engine: ONNX Runtime readers (speech, music-lyrics), Whisper, audio front ends
│   ├── tag-repair/        Fix tags rules and judgement
│   └── adapters/          library-filesystem, metadata-tags, persistence-sqlite
├── web/app/               Web UI (src/) and the Electron main process (electron/)
├── tools/                 Build, packaging, installer and check scripts (and the Python lyric-sync prototype)
├── third_party/           provenance.toml and source-intake rules (downloads are git-ignored)
```

---

## Build and run

The easiest way: double-click `Start MediaVerse Studio.cmd` (or run `tools\start-mediaverse.ps1`; `-Fresh` uses a
throwaway data folder, `-SkipBuild` skips rebuilding).

Tests and manual builds need a current Rust toolchain and Node.js LTS:

```powershell
cargo test --workspace                  # set MEDIAVERSE_LAME_PATH to a built lame.exe to include the MP3 tests
npm --prefix web/app install
npm --prefix web/app test
npm --prefix web/app run test:electron
```

Native parts are built separately: `tools/build-libcdio-mingw.ps1` then `tools/build-cd-helper.ps1` (needs MSYS2
UCRT64), and LAME with `tools/build-lame-4.1.ps1`. A test copy: `tools/package-windows.ps1`; a single-file
installer: `tools/make-installer.ps1` (see `docs/installer.md`). Release steps: `docs/release-checklist.md`.

---

## Safety and privacy

- Your audio files are authoritative until you approve a change. Tag, picture and lyric edits are confirmed
  first, and each file is replaced only after the new copy is checked.
- Listening history (for Home) is on until you switch it off in Settings; it never leaves your computer and
  can be cleared.
- Online lookups happen only for what you ask: a disc's table of contents for album details, and a song's
  title, artist, album and length for lyrics.
- API keys are entered in Settings and kept in your data folder, never in the program or the repository.

## License

MediaVerse Studio is free software, licensed under the [GNU General Public License, version 3 or (at your option) any later version](LICENSE).
Anyone who shares a copy or a changed version must share it under the same licence, with its source code, so
it stays free for everyone. Bundled components (libcdio, libcdio-paranoia, LAME, Electron and others) keep
their own licences; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and
[`third_party/provenance.toml`](third_party/provenance.toml).

The name "MediaVerse Studio" and its logo are not covered by the GPL: changed versions need their own name. See
[`TRADEMARKS.md`](TRADEMARKS.md).

## Supporting the services behind it

MediaVerse Studio is free and will stay free; it is made in spare time and has no donation link. The disc, album, cover and lyric details it fills in come from services run by individuals and non-profits who depend on gifts. If you would like to give something back, please consider them (in the order the project's owner would put them):

- **[LRCLIB](https://lrclib.net/)**: A free, nonprofit community lyrics database (its own words), and where the program finds most time-synced lyrics. Its home page has a Support LRCLIB button with ways to give, including a monthly goal.
- **[gnudb](https://gnudb.org/donate.php)**: A free, advertising-free CD database operated by an individual (its own words) and kept going by donations; its home page says donations do not yet cover its costs. It is the second opinion after MusicBrainz when you rip a disc.
- **[Jellyfin](https://jellyfin.org/contribute)**: The volunteer-built media server this program works with; its site says its costs are paid through donations from users.
- **[MusicBrainz and the MetaBrainz Foundation](https://metabrainz.org/donate)**: The open music encyclopedia behind the disc and album lookups, run by a non-profit foundation.
- **[Wikimedia](https://donate.wikimedia.org/)**: Its Commons library is where artist photos come from.
- **[Internet Archive](https://archive.org/donate)**: Stores the pictures of the Cover Art Archive that the program finds for your albums.

The same list is in the program under Settings > About, and on the [support page](https://mediaverse.studio/support.html) of the website.

## Credits

Created and maintained by Kris Turner. Thank you to Jason Williams for the inspiration and encouragement to build it. The outside software the program builds on is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). See also [AUTHORS.md](AUTHORS.md).
