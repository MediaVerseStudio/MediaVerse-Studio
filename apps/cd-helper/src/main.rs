//! MediaVerse CD helper: the native, read-only drive access process (ADR 0004).
//!
//! Speaks the same line-delimited JSON as the sidecar (ADR 0003): one request per line on stdin,
//! one response or event per line on stdout, diagnostics on stderr. Commands:
//!   list_drives                          -> [{device, vendor, model, revision}]
//!   read_toc {device}                    -> {tracks, leadout_lsn}
//!   calibrate {device, disc, date, pressings_hex?, existing?}
//!                                        -> report; emits `calibration-progress` events
//!   cancel                               -> stops a running calibration
//!   shutdown
//! Only builds fully where libcdio has been built: x86_64-pc-windows-gnu (see tools/build-cd-helper.ps1) and Linux
//! (tools/linux/build-native.sh). `build.rs` sets `cfg(libcdio)` there.

#[cfg(libcdio)]
mod native;

#[cfg(libcdio)]
mod service;

#[cfg(libcdio)]
fn main() {
    service::run();
}

#[cfg(not(libcdio))]
fn main() {
    eprintln!(
        "mediaverse_cd_helper was built without libcdio (see tools/build-cd-helper.ps1, or tools/linux/build-native.sh on Linux)."
    );
    std::process::exit(1);
}
