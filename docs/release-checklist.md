# Release checklist

Steps to do whenever the program's version number changes (`version` under `[workspace.package]` in
`Cargo.toml`, and `web/app/package.json`).

1. **Update the AcoustID application registration** at https://acoustid.org/application/38031 to the
   new version number. Then change `ACOUSTID_REGISTERED_VERSION` in
   `crates/disc-metadata/src/lib.rs` to the same value. A test
   (`the_acoustid_registration_matches_the_program_version`) fails after a version bump until that
   constant is updated, so the step cannot be forgotten silently.
2. Check that the other services' terms still match what `docs/architecture/0006-disc-metadata-lookup.md`
   records: MusicBrainz rate limit and User-Agent rules, AcoustID rate limit (3 requests per second)
   and non-commercial terms, and the gnudb application-registration requirement.
3. Run every test suite: `cargo test --workspace`, and in `web/app`
   `npm test` and `npm run test:electron`.
4. **Keys.** The project's AcoustID application key is **not a secret** (D221): it identifies the program and is meant to
   be built into it. Make sure the release has it: `tools\make-installer.ps1` reads it from `MEDIAVERSE_ACOUSTID_KEY` or
   `%USERPROFILE%\.mediaverse\acoustid-key.txt` and says which it did. Without it the program starts with no key and the
   Settings page asks. People's own keys (the AcoustID user API key, Discogs, TheAudioDB, Fanart.tv) and MusicBrainz
   contact details are secrets or private: they are entered in Settings and never go into the source or a build.
5. Published binaries need their corresponding source, patches, build instructions and notices
   (`third_party/README.md`). Review and record unresolved rights, licence, service and platform questions;
   recommend qualified advice when a material question cannot be resolved from reliable sources.
6. **Personal data check.** Run `pwsh tools/check-before-public.ps1` (it automates most of this; see also GitHub issue #3). Before the repository is made public or a build is shared: confirm the
   repository visibility; run `git log --all --format='%ae' | sort -u` and make sure no personal
   email address appears (use the GitHub no-reply address; set `git config user.email` for this
   repository); `git grep` for email addresses, `password`, `token` and any real API key; check that
   test fixtures contain only made-up values. Keys and contact details belong in the user's own
   settings, never in the program or its documentation.
7. **FLAC reference check.** Run `pwsh tools/fetch-flac-reference.ps1` once, then
   `cargo test -p mediaverse_ripper --test reference_decoder -- --nocapture`. It must not say SKIPPED. It
   tests our FLAC files with Xiph's own decoder in strict mode (ADR 0005).
8. **Installer.** Run `tools\make-installer.ps1` and test `dist-installer\MediaVerse-Studio-Setup.exe` on a clean virtual machine (see docs/installer.md) before sharing a build; the shipped bundle must also carry the source and notices required by the third-party licences.
9. **CI on the commit being released.** CI runs for pushes to main and for pull requests into main (not for every push to a long-lived branch). Open a pull request, or start the workflow by hand from the Actions tab, and wait for it to be green before a build is shared or a branch is merged.
10. **Going public** has its own gates (privacy of the history, licences and notices, signing, services, accounts): docs/roadmap.md, section 3. Run pwsh tools/check-before-public.ps1 last; it must end with "nothing found".
