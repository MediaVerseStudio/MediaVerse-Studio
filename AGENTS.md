# MediaVerse Studio - AI Project Guidance

This file is the tool-neutral entry point for any AI agent, automated reviewer, or human contributor working on MediaVerse Studio. Do not rely on tool-specific prompts or assume earlier rules, plans, or decisions are infallible truth—verify claims against the current code, tests, platform docs, and real devices, and update stale guidance when behavior or priorities change.

At the start of a session, review "Current investigation & engineering priorities" in [`docs/roadmap.md`](docs/roadmap.md) for the owner's latest priorities. Use them as context, not as a reason to interrupt or expand an unrelated request.

Before changing code, read:

1. [`Guiding Documents/MediaVerse Studio - Project Brief.md`](Guiding%20Documents/MediaVerse%20Studio%20-%20Project%20Brief.md)
2. [`Guiding Documents/Windows CD Ripping and MP3 Policy.md`](Guiding%20Documents/Windows%20CD%20Ripping%20and%20MP3%20Policy.md)
3. [`Guiding Documents/Playback, Casting, and Platform Architecture.md`](Guiding%20Documents/Playback,%20Casting,%20and%20Platform%20Architecture.md)
4. [`Guiding Documents/Third-Party Software and Licensing.md`](Guiding%20Documents/Third-Party%20Software%20and%20Licensing.md)
5. [`Guiding Documents/Navidrome Tagging Compatibility.md`](Guiding%20Documents/Navidrome%20Tagging%20Compatibility.md)
6. [`Guiding Documents/Feature Roadmap and Reference Review.md`](Guiding%20Documents/Feature%20Roadmap%20and%20Reference%20Review.md)

The original `.docx` files in `Guiding Documents` are historical background only. If they conflict with the Markdown specifications above, follow the Markdown specifications and flag any substantive discrepancy.

## Project invariants

- **Windows desktop first, Android & TV co-equal in UX standards:** Do not make Windows-only capabilities prerequisites for Android or TV library, playback, lyrics, or casting features. Keep Android and Android Auto compliant with Google Play Store policies (no `READ_MEDIA_IMAGES` for folder covers, no unprotected exported `ContentProvider`, safe TLS/network rules, `.aab` + R8 release packaging, and Android Auto UX guidelines).
- **MP3-focused playback library:** The everyday playback library is deliberately **MP3-focused** (LAME `-V0` VBR default, or CBR `-b 320` / `--preset insane`) for maximum compatibility across players old and new, with optional lossless FLAC masters preserved in the separate, un-scanned `Media Library Archive`. Do not break or drop support for user-imported non-MP3 files (FLAC, M4A, WAV, OGG, Opus) in playback, metadata, artwork, or lyrics tools where the underlying tag/decoder libraries already support them.
- **Sound quality & headroom:** Audio extraction must preserve and verify source PCM before any lossy encoding when possible; MP3 output is lossy and must never be described as bit-perfect. Playback DSP, equalizers, and ReplayGain/volume levelling must preserve headroom and protect against clipping (target ReplayGain 2.0 `-18 LUFS` with peak/limiter protection rather than un-limited upward-only boosts).
- **Front-end & UI quality:** Keep the web-based UIs Chromium-compatible, fast, visually cohesive across PC/Phone/TV/Cast, and accessible without assuming desktop WebView or Chrome APIs exist on mobile or TV. Guide new users cleanly through setup (short labels, progressive disclosure via `?` help) without slowing down daily use, and display synced/plain lyrics wherever possible.
- **Platform boundaries:** Keep platform-specific code behind narrow, documented interfaces. Do not expose C++ or DLL details throughout the Rust application.
- **Gate on real OS/API versions, never assumed proxies:** Express and enforce compatibility strictly by the actual OS version, engine, or API capability (for example, Tizen 7.0+, Android `minSdk 30`, or runtime feature checks)—never by assumed proxy mappings like TV model years, device generations, or hardware tiers. Never invent or state unverified equivalences in code, docs, or store copy.
- **Separate cancellable services:** Treat CD ripping, metadata lookup, lyrics lookup, playback, and casting as separate services with explicit errors and cancellable background work.
- **File safety & privacy:** Do not overwrite or reorganize a user's files without clear user action. Prefer preview, confirmation, and recoverable operations. Protect API keys, access tokens, and private library data; never commit credentials or echo secret values in logs, examples, or generated documentation.

## Formatting and verification across tools

Every automated check below should be runnable regardless of which editor, CLI, or AI tool is inspecting the project:

- **Rust version, before any build:** GitHub always builds with the newest stable Rust, and this project does not pin a version. Before building or testing, run `rustup check`; if `stable` has an update, run `rustup update stable`, so the local version matches GitHub's (details in [`docs/ci.md`](docs/ci.md)).
- **Rust (`Cargo.toml` workspace):** Standard `rustfmt` with default settings (there is deliberately no `rustfmt.toml`). Run `cargo fmt --all --check` and `cargo test --workspace`. Never mix formatting-only sweeps with feature commits; put formatting-only cleanups in their own commit and add it to `.git-blame-ignore-revs`.
- **Web / TypeScript / Electron (`web/app`):** Run `npm test` (runs `tsc --noEmit` and unit tests across `src/`, `tv/`, `phone/`), `npm run build`, `npm run tv:build`, `npm run phone:build`, and `npm run test:electron`. Do not run Rust formatters over JS/TS or the reverse.
- **Android (`apps/android`):** Run `.\gradlew.bat testDebugUnitTest` (and `assembleRelease` / `bundleRelease` or `tools/build-android.ps1` with Android SDK configured).
- Do not run commands that rewrite many files (`cargo fmt --all`, codemods, `git checkout -- .`) on a dirty working tree without checking `git status` first.

## Implementation expectations

- Follow clean, modular boundaries and keep changes focused. Prefer typed interfaces, explicit errors, and tests for observable behavior.
- Keep long-running scans, fingerprinting, ripping, tag writes, audio decoding, and network operations off the UI thread. Report progress and support cancellation where practical.
- Check relevant platform and third-party documentation before implementing integrations. Do not invent SDK APIs or claim a capability works based only on a shared browser engine or emulator.
- Evaluate third-party dependencies, binaries, codecs, models, and services using [`Guiding Documents/Third-Party Software and Licensing.md`](Guiding%20Documents/Third-Party%20Software%20and%20Licensing.md). Routine, low-risk additions for a requested task need not wait for a separate owner decision; escalate unresolved rights, meaningful product or distribution risks, costs, and consequential tradeoffs. The native source `approved_for_build` gate remains in effect.
- Previously rejected options may be reassessed when evidence, versions, or requirements change. Keep the recorded reasons and current architecture; obtain an owner decision before replacing a major architectural component.
- **Branch & review workflow ([`docs/workflow.md`](docs/workflow.md)):** `main` is the stable branch and is never worked on directly; changes go to `develop` first and reach `main` only by an owner-approved pull request. Keep project documentation (`AGENTS.md`, `docs/README.md`, `docs/roadmap.md`, `docs/decision-log.md`) accurate and tool-agnostic so any agent or contributor can audit the codebase cleanly.
- Ask the owner before every `git push`. Record material accepted decisions in `docs/decision-log.md` and update affected guidance, roadmap, and release information when the change makes them inaccurate.
- Do not reverse engineer or redistribute binaries unless their provenance, license, and applicable permissions have been verified.
