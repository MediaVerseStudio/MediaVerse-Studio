//! Review > Lyrics: removes the times from blank lines in songs' time-stamped lyrics (owner, 2026-11-28; D224). Blank lines separate verses and are never timed
//! (D223), but files written earlier hold timed blank lines, which other players show as empty highlighted lines.
//!
//! Only the time-stamped copy (SYLT) is rewritten: the words, the verse breaks in them, every other tag and the audio stay as they are. A song is left alone
//! when removing the lines could lose something. Every change is journalled, so `undo_picture_batch` puts the old timing back. The page asks for a few songs
//! at a time, so it can show progress and stop between requests.

use crate::library_cover::resolve_in_library;
use crate::library_media::set_synced_lyrics;
use mediaverse_ripper::id3::{self, LyricsChange, SyncedLine, TagEdit};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::Path;

/// Every batch of this tool starts with this; a run is `blank-<time>`, its batches `blank-<time>-<n>`.
const PREFIX: &str = "blank-";
const MAX_CHECK: usize = 100;
const MAX_REMOVE: usize = 25;
const MAX_TAG: u64 = 64 * 1024 * 1024;

#[derive(Debug, PartialEq)]
enum Found {
    /// No timed blank line.
    Nothing,
    /// `kept`: the timed lines without the blank ones.
    Remove {
        kept: Vec<(u32, String)>,
        blanks: usize,
    },
    /// It has timed blank lines but is left as it is, and why.
    Leave(&'static str),
}

/// The ID3 tag at the start of a file, without reading the audio behind it (the library is often on a network share). `None`: no tag.
fn read_tag(file: &Path) -> Result<Option<Vec<u8>>, String> {
    let problem = |e: std::io::Error| format!("could not read the file: {e}");
    let mut open = std::fs::File::open(file).map_err(problem)?;
    let mut tag = Vec::new();
    open.by_ref()
        .take(10)
        .read_to_end(&mut tag)
        .map_err(problem)?;
    if tag.len() < 10 || &tag[..3] != b"ID3" {
        return Ok(None);
    }
    let size = tag[6..10]
        .iter()
        .fold(0u64, |all, &b| (all << 7) | u64::from(b & 0x7F));
    if size > MAX_TAG {
        return Err("the tag is too large".to_owned());
    }
    open.take(size).read_to_end(&mut tag).map_err(problem)?;
    Ok(Some(tag))
}

fn blank(line: &SyncedLine) -> bool {
    line.text.trim().is_empty()
}

/// Whether the plain words have a blank line between two lines of words.
fn has_verse_break(words: &str) -> bool {
    let mut after_words = false;
    let mut gap = false;
    for line in words.lines() {
        if line.trim().is_empty() {
            gap = after_words;
        } else if gap {
            return true;
        } else {
            after_words = true;
        }
    }
    false
}

fn look(tag: &[u8]) -> Result<Found, String> {
    let frames = id3::read_frames(tag).map_err(|e| e.to_string())?;
    let timed: Vec<_> = frames.iter().filter(|f| f.id == "SYLT").collect();
    let Some(first) = timed.first() else {
        return Ok(Found::Nothing);
    };
    let lines = id3::frame_synced(first).map_err(|e| e.to_string())?;
    let blanks = lines.iter().filter(|l| blank(l)).count();
    if blanks == 0 {
        return Ok(Found::Nothing);
    }
    if timed.len() > 1 {
        return Ok(Found::Leave("it holds more than one set of timed lyrics"));
    }
    let words = |frames: &[id3::Frame]| {
        frames
            .iter()
            .find(|f| f.id == "USLT")
            .map(|f| f.body.clone())
    };
    // A break between two lines of words that only the timing shows would be lost.
    let mut in_time: Vec<&SyncedLine> = lines.iter().collect();
    in_time.sort_by_key(|l| l.milliseconds);
    let between = in_time
        .iter()
        .skip_while(|l| blank(l))
        .skip_while(|l| !blank(l))
        .any(|l| !blank(l));
    let plain = frames
        .iter()
        .find(|f| f.id == "USLT")
        .and_then(|f| id3::frame_lyrics(f).ok());
    if between && !plain.is_some_and(|p| has_verse_break(&p)) {
        return Ok(Found::Leave("its verse breaks are only in the timing"));
    }
    let kept: Vec<SyncedLine> = lines.iter().filter(|l| !blank(l)).cloned().collect();
    // Try the rewrite in memory: the other lines and the words must come out exactly as they were.
    let rewritten = id3::edit_tag(
        tag,
        &TagEdit {
            pictures: vec![],
            lyrics: Some(LyricsChange::Synced(kept.clone())),
        },
    )
    .map_err(|e| e.to_string())?;
    let after = id3::read_frames(&rewritten).map_err(|e| e.to_string())?;
    let after_lines = match after.iter().find(|f| f.id == "SYLT") {
        Some(frame) => id3::frame_synced(frame).map_err(|e| e.to_string())?,
        None => Vec::new(),
    };
    let same = after_lines.len() == kept.len()
        && after_lines
            .iter()
            .zip(&kept)
            .all(|(a, b)| a.milliseconds == b.milliseconds && a.text == b.text)
        && words(&after) == words(&frames);
    if !same {
        return Ok(Found::Leave("rewriting it would change its other lines"));
    }
    Ok(Found::Remove {
        kept: kept.into_iter().map(|l| (l.milliseconds, l.text)).collect(),
        blanks,
    })
}

fn look_at(path: &str, library_root: Option<&Path>) -> Result<Found, String> {
    let file = resolve_in_library(path, library_root)?;
    if !file
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("mp3"))
    {
        return Ok(Found::Nothing);
    }
    match read_tag(&file)? {
        Some(tag) => look(&tag),
        None => Ok(Found::Nothing),
    }
}

fn paths_of(args: &Value, most: usize) -> Result<Vec<&str>, String> {
    let paths: Vec<&str> = args["paths"]
        .as_array()
        .ok_or("'paths' must be a list of files.")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    if paths.is_empty() || paths.len() > most {
        return Err(format!("Give between 1 and {most} files."));
    }
    Ok(paths)
}

/// `blank_timing_check {paths}`: reads only. `{songs: [{path, blanks}], left: [{path, reason}], unreadable: [{path, error}]}`.
pub fn check(args: &Value, library_root: Option<&Path>) -> Result<Value, String> {
    let (mut songs, mut left, mut unreadable) = (Vec::new(), Vec::new(), Vec::new());
    for path in paths_of(args, MAX_CHECK)? {
        match look_at(path, library_root) {
            Ok(Found::Nothing) => {}
            Ok(Found::Remove { blanks, .. }) => {
                songs.push(json!({ "path": path, "blanks": blanks }))
            }
            Ok(Found::Leave(reason)) => left.push(json!({ "path": path, "reason": reason })),
            Err(error) => unreadable.push(json!({ "path": path, "error": error })),
        }
    }
    Ok(json!({ "songs": songs, "left": left, "unreadable": unreadable }))
}

/// `blank_timing_remove {paths, batch}`: each song is looked at again and, if it still qualifies, its timed lines are written without the blank ones.
/// `{results: [{path, ok, removed, error?}]}`.
pub fn remove(args: &Value, library_root: Option<&Path>, data_dir: &Path) -> Result<Value, String> {
    let batch = args["batch"]
        .as_str()
        .filter(|b| b.starts_with(PREFIX))
        .ok_or("Give the run's batch id.")?;
    let results: Vec<Value> = paths_of(args, MAX_REMOVE)?
        .into_iter()
        .map(|path| {
            let done = match look_at(path, library_root) {
                Ok(Found::Nothing) => Ok(0),
                Ok(Found::Remove { kept, blanks }) => {
                    set_synced_lyrics(path, &kept, batch, library_root, data_dir).map(|()| blanks)
                }
                Ok(Found::Leave(reason)) => Err(format!("left as it is: {reason}")),
                Err(error) => Err(error),
            };
            match done {
                Ok(removed) => json!({ "path": path, "ok": true, "removed": removed }),
                Err(error) => json!({ "path": path, "ok": false, "removed": 0, "error": error }),
            }
        })
        .collect();
    Ok(json!({ "results": results }))
}

/// `blank_timing_runs`: the runs that can still be undone, newest first: `{runs: [{run, at, songs, batches: [{batch, paths}]}]}`.
pub fn runs(data_dir: &Path) -> Value {
    let mut found: BTreeMap<String, BTreeMap<String, Vec<String>>> = BTreeMap::new();
    for entry in std::fs::read_dir(data_dir.join("picture-batches"))
        .into_iter()
        .flatten()
        .flatten()
    {
        let batch = entry.file_name().to_string_lossy().into_owned();
        let Some((run, _)) = batch
            .rsplit_once('-')
            .filter(|(run, _)| run.starts_with(PREFIX))
        else {
            continue;
        };
        let Ok(journal) = std::fs::read_to_string(entry.path().join("journal.tsv")) else {
            continue;
        };
        let mut paths: Vec<String> = journal
            .lines()
            .filter_map(|l| l.strip_prefix("synced_replaced\t")?.split('\t').next())
            .map(str::to_owned)
            .collect();
        paths.sort();
        paths.dedup();
        if !paths.is_empty() {
            found
                .entry(run.to_owned())
                .or_default()
                .insert(batch.clone(), paths);
        }
    }
    let runs: Vec<Value> = found
        .into_iter()
        .rev()
        .map(|(run, batches)| {
            json!({
                "run": run,
                "at": run[PREFIX.len()..].parse::<u64>().unwrap_or(0),
                "songs": batches.values().map(Vec::len).sum::<usize>(),
                "batches": batches.into_iter().map(|(batch, paths)| json!({ "batch": batch, "paths": paths })).collect::<Vec<_>>(),
            })
        })
        .collect();
    json!({ "runs": runs })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library_media::{track_lyrics, undo_picture_batch, update_track_media};
    use mediaverse_ripper::id3::TagSet;

    const AUDIO: [u8; 8] = [0xFF, 0xFB, 0x90, 0x00, 1, 2, 3, 4];

    fn line(ms: u32, text: &str) -> SyncedLine {
        SyncedLine {
            milliseconds: ms,
            text: text.to_owned(),
        }
    }

    /// A song file holding these words and timed lines, as an earlier version or another program wrote them.
    fn song(root: &Path, name: &str, words: Option<&str>, timed: &[(u32, &str)]) -> String {
        let mut bytes = id3::write_tag(&TagSet {
            title: name.to_owned(),
            ..TagSet::default()
        })
        .unwrap();
        bytes.extend_from_slice(&AUDIO);
        let synced: Vec<SyncedLine> = timed.iter().map(|(ms, t)| line(*ms, t)).collect();
        let lyrics = match words {
            Some(plain) => LyricsChange::Set {
                plain: plain.to_owned(),
                synced,
            },
            None => LyricsChange::Synced(synced),
        };
        let tag = id3::edit_tag(
            &bytes,
            &TagEdit {
                pictures: vec![],
                lyrics: Some(lyrics),
            },
        )
        .unwrap();
        let old = id3::tag_length(&bytes).unwrap();
        let mut file = tag;
        file.extend_from_slice(&bytes[old..]);
        let path = root.join(format!("{name}.mp3"));
        std::fs::write(&path, file).unwrap();
        path.to_string_lossy().into_owned()
    }

    fn folders(name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let base = std::env::temp_dir().join(format!("mv-blank-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let (root, data) = (base.join("music"), base.join("data"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        (root, data)
    }

    const TIMED: [(u32, &str); 5] = [
        (500, ""),
        (1000, "one"),
        (5000, " "),
        (9000, "\u{266a}"),
        (20_000, ""),
    ];

    #[test]
    fn only_timed_blank_lines_are_removed_and_undo_puts_them_back() {
        let (root, data) = folders("remove");
        let path = song(&root, "a", Some("one\n\n\u{266a}"), &TIMED);
        let before = std::fs::read(&path).unwrap();
        let args = json!({ "paths": [path] });
        let found = check(&args, Some(&root)).unwrap();
        assert_eq!(found["songs"][0]["blanks"], 3);
        assert_eq!(std::fs::read(&path).unwrap(), before, "checking only reads");

        let done = remove(
            &json!({ "paths": [path], "batch": "blank-100-1" }),
            Some(&root),
            &data,
        )
        .unwrap();
        assert_eq!(done["results"][0]["removed"], 3, "{done}");
        let now = track_lyrics(&path, Some(&root)).unwrap();
        assert_eq!(
            now["lines"],
            json!([{ "ms": 1000, "text": "one" }, { "ms": 9000, "text": "\u{266a}" }])
        );
        assert_eq!(now["plain"], "one\n\n\u{266a}", "the words stay");
        assert!(std::fs::read(&path).unwrap().ends_with(&AUDIO));
        assert_eq!(check(&args, Some(&root)).unwrap()["songs"], json!([]));

        let listed = runs(&data);
        assert_eq!(listed["runs"][0]["run"], "blank-100");
        assert_eq!(listed["runs"][0]["at"], 100);
        assert_eq!(listed["runs"][0]["songs"], 1);
        assert_eq!(listed["runs"][0]["batches"][0]["batch"], "blank-100-1");
        undo_picture_batch("blank-100-1", Some(&root), &data).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), before, "exactly as before");
        assert_eq!(runs(&data)["runs"], json!([]));
    }

    #[test]
    fn a_song_whose_breaks_are_only_in_the_timing_is_left_alone() {
        let (root, data) = folders("leave");
        let breaks = [(1000, "one"), (5000, ""), (9000, "two")];
        let no_break_in_words = song(&root, "b", Some("one\ntwo"), &breaks);
        let no_words = song(&root, "c", None, &breaks);
        // Blank lines before the first and after the last words hold no verse break.
        let ends_only = song(&root, "d", None, &[(0, ""), (1000, "one"), (9000, "")]);
        let untouched = std::fs::read(&no_words).unwrap();
        let paths = json!([no_break_in_words, no_words, ends_only]);
        let found = check(&json!({ "paths": paths }), Some(&root)).unwrap();
        assert_eq!(found["left"].as_array().unwrap().len(), 2, "{found}");
        assert_eq!(found["songs"][0]["path"], ends_only);
        let done = remove(
            &json!({ "paths": paths, "batch": "blank-200-1" }),
            Some(&root),
            &data,
        )
        .unwrap();
        assert_eq!(done["results"][0]["ok"], false);
        assert_eq!(done["results"][2]["removed"], 2);
        assert_eq!(std::fs::read(&no_words).unwrap(), untouched);
    }

    #[test]
    fn songs_without_timed_blank_lines_and_bad_requests_change_nothing() {
        let (root, data) = folders("nothing");
        let timed = song(&root, "e", Some("one"), &[(1000, "one")]);
        // The program's own saving of lyrics with verse breaks leaves nothing for this tool (D223).
        update_track_media(
            &json!({ "paths": [timed], "lyrics": { "text": "[00:01.00]one\n\n[00:09.00]two" } }),
            Some(&root),
            &data,
        )
        .unwrap();
        let bare = root.join("f.mp3");
        std::fs::write(&bare, AUDIO).unwrap();
        let args = json!({ "paths": [timed, bare.to_string_lossy()] });
        let found = check(&args, Some(&root)).unwrap();
        assert_eq!(found, json!({ "songs": [], "left": [], "unreadable": [] }));
        assert!(
            remove(
                &json!({ "paths": [timed], "batch": "lyr-1" }),
                Some(&root),
                &data
            )
            .is_err()
        );
        assert!(check(&json!({ "paths": [] }), Some(&root)).is_err());
        let outside = std::env::temp_dir().join("outside.mp3");
        let refused = check(
            &json!({ "paths": [outside.to_string_lossy()] }),
            Some(&root),
        )
        .unwrap();
        assert_eq!(refused["unreadable"].as_array().unwrap().len(), 1);
        assert!(has_verse_break("a\n\nb") && !has_verse_break("\n\na\nb\n\n"));
    }
}
