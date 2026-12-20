# Continuous integration (GitHub Actions)

`.github/workflows/ci.yml` runs automated Rust and web checks on a clean Windows machine when code is pushed to `main` or `develop`, on pull requests into `main` or `develop`, and on manual `workflow_dispatch` runs. Since the repository went public on `2026-11-25`, standard GitHub Actions runners are free for public repositories (including documentation-only updates, so the required `"test"` check always reports).

`.github/workflows/linux.yml` builds and smoke-tests the Linux `.deb`/`.tar.gz` test bundle and runs Rust/web tests on `ubuntu-24.04` when a push to `develop` changes Linux code or the version number (`tools/linux/needs-build.sh` decides; owner, 2026-12-19), and for manual runs.

## What runs today (`ci.yml`)
- **Rust:** `cargo fmt --all --check` (standard `rustfmt`, no `rustfmt.toml`) and `cargo test --workspace`.
- **Web / Electron (`web/app`):** `npm ci`, `npm test` (`tsc --noEmit` + unit tests across `src/`, `tv/`, `phone/`), `npm run build`, `npm run tv:build`, `npm run phone:build`, and `npm run test:electron` (with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`).
- **Android (`apps/android`, on Ubuntu):** phone and TV web bundles, then `testDebugUnitTest` and `assembleDebug`.
- **Skipped in CI today:** the native CD helper (requires MSYS2/`libcdio` and a real optical drive) and LAME encoder tests (skip when `lame.exe` is absent).

## Rust version: match GitHub before building
CI runs `rustup update stable`, so GitHub always uses the newest stable Rust. A local copy changes only when someone updates it, so the two can drift apart. Before a build or test run:

1. `rustup check` shows whether `stable` is up to date. If it is not, run `rustup update stable`.
2. To compare with GitHub directly, run `rustc --version` and look at the "Rust toolchain" step of the latest CI run.
3. After an update, run `cargo fmt --all --check` and `cargo test --workspace` before relying on the new version.

## Saved build files and download retries
GitHub keeps saved files ("caches") up to 10 GB per repository by default and drops the least recently used ones. On 2026-12-19 an Android build of `main` found no saved libraries, downloaded them all, and was refused by Maven Central (429 Too Many Requests). Since then:

- Rust build files are saved without debug information or incremental data, and separately for each Rust version.
- Only pushes to `main` and `develop` save files. Pull requests read the copy from their target branch or from `main`.
- The Android step tries up to three times, but only when a library server refused or dropped a download. Real build and test failures still stop at once.

## Current CI gaps (updated 2026-12-19, `docs/roadmap.md` Priority 5)
1. **Android (`apps/android`):** `lint` is not run.
2. **Upstream monitoring:** GitHub vulnerability alerts are enabled, but there is no Dependabot version-update or Renovate config; check upstream releases manually (~monthly and before releases) per `docs/roadmap.md`.

Only official GitHub actions pinned to exact commit SHAs are used (`actions/checkout`, `actions/setup-node`, `actions/cache`, `actions/upload-artifact`). No repository secrets are required by `ci.yml`.
