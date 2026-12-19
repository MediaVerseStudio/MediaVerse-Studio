use mediaverse_sidecar::drives::{Drives, LibraryRoot};
use mediaverse_sidecar::{Output, ready_message, serve};
use std::io::{self, BufReader};
use std::path::PathBuf;
use std::sync::Arc;

fn data_dir_argument() -> Option<PathBuf> {
    let mut args = std::env::args().skip(1);
    while let Some(argument) = args.next() {
        if argument == "--data-dir" {
            return args.next().map(PathBuf::from);
        }
    }
    None
}

/// Linux reads the list of library folders (`LD_LIBRARY_PATH`) only when a program starts, so the folders the person set for the
/// Lyric AI (CUDA, say) are put there by starting this program once more in its own place.
#[cfg(target_os = "linux")]
fn with_library_folders(data_dir: &std::path::Path) {
    use std::os::unix::process::CommandExt;
    const DONE: &str = "MEDIAVERSE_LIBRARY_FOLDERS_SET";
    let folders = mediaverse_sidecar::lyric_ai::load_config(data_dir).library_folders;
    if folders.is_empty() || std::env::var_os(DONE).is_some() {
        return;
    }
    let before = std::env::var_os("LD_LIBRARY_PATH").unwrap_or_default();
    let all = folders
        .into_iter()
        .chain(std::env::split_paths(&before).filter(|folder| !folder.as_os_str().is_empty()));
    if let (Ok(all), Ok(program)) = (std::env::join_paths(all), std::env::current_exe()) {
        let problem = std::process::Command::new(program)
            .args(std::env::args_os().skip(1))
            .env("LD_LIBRARY_PATH", all)
            .env(DONE, "1")
            .exec();
        eprintln!("The Lyric AI's library folders could not be set: {problem}");
    }
}

fn main() {
    let output = Output::new(io::stdout());
    let Some(data_dir) = data_dir_argument() else {
        eprintln!("usage: mediaverse_sidecar --data-dir <path>");
        std::process::exit(2);
    };

    #[cfg(target_os = "linux")]
    with_library_folders(&data_dir);

    let host = match mediaverse_host::Host::open(&data_dir, Arc::new(output.clone())) {
        Ok(host) => Arc::new(host),
        Err(error) => {
            eprintln!("MediaVerse sidecar failed to start: {}", error.message);
            std::process::exit(1);
        }
    };

    // The drive code asks the library host where the Main Media Library is.
    let library_host = host.clone();
    let library_root: LibraryRoot = Arc::new(move || {
        library_host
            .dispatch("collection_status", serde_json::Value::Null)
            .ok()
            .and_then(|status| status["root"].as_str().map(PathBuf::from))
    });
    let drives = Drives::new(&data_dir, output.clone(), library_root);
    output.send(&ready_message());
    serve(&host, &drives, &output, BufReader::new(io::stdin().lock()));
}
