# Documentation index

Start with [`../AGENTS.md`](../AGENTS.md) for current, tool-neutral contributor and agent instructions, and the
[Guiding Documents](../Guiding%20Documents/) for product and architecture context. [`roadmap.md`](roadmap.md)
holds the active priorities and store roadmap (`2026-12-08`, D227); historical snapshots and earlier
decisions remain for context, and later accepted decisions supersede them. Verify current status against the
code, Git and real-device evidence, and flag substantive conflicts rather than treating older docs as hard truth.

| Document | What it is | Updated |
|---|---|---|
| [`roadmap.md`](roadmap.md) | Active engineering priorities (2026-12-08), Play Store blockers, sound/lyrics/UX tracks, store milestones | 2026-12-08 |
| [`beta-testing.md`](beta-testing.md) | The beta plan: tracks, order of work to the stores, feedback and records, honest labels | 2026-11-23 |
| [`google-play-beta-testing-guide.md`](google-play-beta-testing-guide.md) | Google Play closed test (12+ testers / 14 days), Play Console forms, Samsung beta | 2026-11-20 |
| [`setup-wizard.md`](setup-wizard.md) | Plan for the first-run setup wizard, shorter wording, languages and the Jellyfin connection wizard | 2026-11-28 |
| [`playback-engine-plan.md`](playback-engine-plan.md) | Desktop playback engine, ReplayGain/headroom, WASAPI split & unified Rust engine evaluation | 2026-12-08 |
| [`cast-volume-review.md`](cast-volume-review.md) | Cast volume: behaviour, files, what was tried on devices and what was not, weak points to review | 2026-11-28 |
| [`outstanding.md`](outstanding.md) | The detailed list of things to try by hand, and older roadmap notes | 2026-11-28 |
| [`next-steps.md`](next-steps.md) | The diary: where each session stopped | 2026-11-28 |
| [`decision-log.md`](decision-log.md) | Every decision and its reason (D1 to D227) | 2026-12-08 |
| [`release-checklist.md`](release-checklist.md) | Steps for every Windows and Android release | 2026-12-08 |
| [`ci.md`](ci.md) | Continuous integration: what runs, Linux test workflow, and Android/TV CI gaps | 2026-12-08 |
| [`installer.md`](installer.md) | The test installer and how to try it | 2026-11-07 |
| [`dev-environment.md`](dev-environment.md) | Setting up another PC: tools, versions, build order, and what must be carried across privately | 2026-11-19 |
| [`distribution-plan.md`](distribution-plan.md) | Two Windows downloads, signing and the Microsoft Store, Linux in short | 2026-11-19 |
| [`linux-plan.md`](linux-plan.md) | What is Windows-only today, the steps to a Linux build, testing without a Linux computer | 2026-11-18 |
| [`lyric-ai-plan.md`](lyric-ai-plan.md) | The Lyric AI: pipeline, measurements, shipping shape (built) | 2026-11-19 |
| [`lyric-models.md`](lyric-models.md) | The known lyric models, their ranking, how a person adds one | 2026-11-19 |
| [`lyrics-plan.md`](lyrics-plan.md) | Lyrics lookup, review and what comes next | 2026-11-19 |
| [`casting-plan.md`](casting-plan.md), [`tv-apps.md`](tv-apps.md), [`tv-performance.md`](tv-performance.md), [`tv-screen-saver.md`](tv-screen-saver.md) | Casting and the TV app | 2026-12-06 |
| [`android-app.md`](android-app.md), [`android-feedback-2026-11-14.md`](android-feedback-2026-11-14.md) | The Android app, Play Store blockers, and owner feedback | 2026-12-08 |
| [`jellyfin-review.md`](jellyfin-review.md) | Jellyfin: what to learn from it and how MediaVerse relates | 2026-11-15 |
| [`design-inspiration.md`](design-inspiration.md), [`gnudb-registration.md`](gnudb-registration.md) | Design references; the gnudb registration | 2026-11 |
| [`architecture/`](architecture/) | Architecture decision records 0001 to 0009 | 2026-11 |

**Keeping this consistent:** update the documents actually affected when architecture, product commitments,
contributor instructions or release information materially change. Record material decisions with dates; no fixed
update order is required. Date status claims and verify them before relying on them.
