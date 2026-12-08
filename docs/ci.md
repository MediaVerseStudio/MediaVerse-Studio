# Continuous integration (GitHub Actions)

`.github/workflows/ci.yml` runs automated Rust and web checks on a clean Windows machine when code is pushed to `main` or `develop`, on pull requests into `main` or `develop`, and on manual `workflow_dispatch` runs. Since the repository went public on `2026-11-25`, standard GitHub Actions runners are free for public repositories (including documentation-only updates, so the required `"test"` check always reports).

`.github/workflows/linux.yml` builds and smoke-tests the Linux `.deb`/`.tar.gz` test bundle and runs Rust/web tests on `ubuntu-24.04` for `feat/linux-build` and manual runs.

## What runs today (`ci.yml`)
- **Rust:** `cargo fmt --all --check` (standard `rustfmt`, no `rustfmt.toml`) and `cargo test --workspace`.
- **Web / Electron (`web/app`):** `npm ci`, `npm test` (`tsc --noEmit` + unit tests across `src/`, `tv/`, `phone/`), `npm run build`, and `npm run test:electron` (with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`).
- **Skipped in CI today:** the native CD helper (requires MSYS2/`libcdio` and a real optical drive) and LAME encoder tests (skip when `lame.exe` is absent).

## Current CI gaps (2026-12-08, `docs/roadmap.md` Priority 5)
1. **Android (`apps/android`):** GitHub Actions does not yet run `.\gradlew.bat testDebugUnitTest`, `lint`, or `assembleDebug` (a broken assertion in `CarBrowseTest.kt` or manifest/resource regressions are not caught automatically).
2. **TV & Phone Vite builds (`web/app`):** `ci.yml` runs `npm run build` (desktop) but does not run `npm run tv:build` or `npm run phone:build`.
3. **Upstream monitoring:** GitHub vulnerability alerts are enabled, but there is no Dependabot version-update or Renovate config; check upstream releases manually (~monthly and before releases) per `docs/roadmap.md`.

Only official GitHub actions pinned to exact commit SHAs are used (`actions/checkout`, `actions/setup-node`, `actions/cache`, `actions/upload-artifact`). No repository secrets are required by `ci.yml`.
