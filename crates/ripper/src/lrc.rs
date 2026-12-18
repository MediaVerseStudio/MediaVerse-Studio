//! Reads lyrics in the common `.lrc` format: lines like `[01:23.45]Words`, one or several time
//! stamps per line, optional `[ar:..]`-style information lines, and an `[offset:+500]` correction.
//! Plain text with no time stamps is accepted too. Used for typed or pasted lyrics (the library
//! page) and for lyrics from lookup services.
//!
//! A blank line separates verses. It is layout, never sung: it is kept in the plain words and is
//! never a timed line, whether or not the text gave it a time stamp (D223).

use crate::id3::SyncedLine;

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Lyrics {
    /// Time-stamped lines of words in time order; empty for plain text.
    pub synced: Vec<SyncedLine>,
    /// The words only, one line per line, with no time stamps.
    pub plain: String,
}

/// Parses `mm:ss`, `mm:ss.x`, `mm:ss.xx` or `mm:ss.xxx` into milliseconds.
fn timestamp(text: &str) -> Option<u32> {
    let (minutes, rest) = text.split_once(':')?;
    let (seconds, fraction) = rest.split_once(['.', ':']).unwrap_or((rest, ""));
    let (minutes, seconds): (u32, u32) =
        (minutes.trim().parse().ok()?, seconds.trim().parse().ok()?);
    if seconds >= 60 || minutes > 999 || !fraction.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let milliseconds = match fraction.len() {
        0 => 0,
        1 => fraction.parse::<u32>().ok()? * 100,
        2 => fraction.parse::<u32>().ok()? * 10,
        3 => fraction.parse::<u32>().ok()?,
        _ => return None,
    };
    Some((minutes * 60 + seconds) * 1000 + milliseconds)
}

/// Strips enhanced-LRC word timings (`<00:12.34>`) while leaving ordinary `<...>` text (e.g. `<spoken>`, `<3>`) intact.
fn strip_word_timings(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        let after_open = &rest[open + 1..];
        if let Some(close) = after_open.find('>')
            && timestamp(&after_open[..close]).is_some()
        {
            rest = &after_open[close + 1..];
            continue;
        }
        out.push('<');
        rest = after_open;
    }
    out.push_str(rest);
    out
}

pub fn parse(text: &str) -> Lyrics {
    let normalised = text
        .strip_prefix('\u{feff}')
        .unwrap_or(text)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    // Pre-scan for [offset:+/-ms] (case-insensitive) anywhere in the file so it applies to every timed line.
    let mut offset: i64 = 0;
    for raw in normalised.lines() {
        let trimmed = raw.trim();
        if let Some(inner) = trimmed.strip_prefix('[').and_then(|s| s.strip_suffix(']'))
            && inner.len() > 7
            && inner[..7].eq_ignore_ascii_case("offset:")
            && let Ok(val) = inner[7..].trim().parse::<i64>()
        {
            offset = val;
        }
    }
    // Every time-stamped line and every verse break, a break carrying the time of the line above it so that sorting keeps it there.
    let mut ordered: Vec<SyncedLine> = Vec::new();
    let mut above = 0u32;
    let mut plain: Vec<String> = Vec::new();
    let mut any_timestamp = false;

    for raw in normalised.lines() {
        let mut rest = raw.trim_start();
        let mut stamps = Vec::new();
        while let Some(body) = rest.strip_prefix('[') {
            let Some((inside, after)) = body.split_once(']') else {
                break;
            };
            if let Some(ms) = timestamp(inside) {
                stamps.push(ms);
            } else if inside.len() > 7 && inside[..7].eq_ignore_ascii_case("offset:") {
                stamps.clear();
                rest = "";
                break;
            } else if inside.contains(':')
                && inside
                    .split(':')
                    .next()
                    .is_some_and(|k| k.chars().all(|c| c.is_ascii_alphabetic()))
                && stamps.is_empty()
                && !inside.chars().next().is_some_and(|c| c.is_ascii_digit())
            {
                // An information line such as [ar:Artist] or [ti:Title]: not lyrics.
                rest = "";
                break;
            } else {
                break;
            }
            rest = after.trim_start();
        }
        if stamps.is_empty() {
            let words = strip_word_timings(rest).trim().to_owned();
            if !words.is_empty() && !any_timestamp_line(raw) {
                plain.push(words);
            } else if raw.trim().is_empty() {
                if !plain.is_empty() {
                    plain.push(String::new());
                }
                if any_timestamp {
                    ordered.push(SyncedLine {
                        milliseconds: above,
                        text: String::new(),
                    });
                }
            }
            continue;
        }
        any_timestamp = true;
        let words = strip_word_timings(rest).trim().to_owned();
        for (n, ms) in stamps.into_iter().enumerate() {
            let shifted = (i64::from(ms) - offset).max(0) as u32;
            if n == 0 {
                above = shifted;
            }
            ordered.push(SyncedLine {
                milliseconds: shifted,
                text: words.clone(),
            });
        }
        plain.push(words);
    }
    ordered.sort_by_key(|line| line.milliseconds);
    // For synced lyrics the plain text follows time order, which matters when a line has several stamps.
    let plain_text = if any_timestamp {
        let mut words: Vec<&str> = ordered.iter().map(|l| l.text.as_str()).collect();
        words.dedup_by(|a, b| a.is_empty() && b.is_empty());
        words.join("\n")
    } else {
        plain.join("\n")
    };
    let synced = ordered.into_iter().filter(|l| !l.text.is_empty()).collect();
    Lyrics {
        synced,
        plain: plain_text.trim_matches('\n').to_owned(),
    }
}

/// A line reduced to its letters and digits, for finding the same line in two copies of the words.
fn line_key(line: &str) -> String {
    line.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Time-stamped text (`lrc`) with the verse breaks of `words` (the same lyrics, plain or time-stamped) put back as empty lines. Lines are matched in
/// order, looking a few ahead, so labels or lines left out of the timing do not lose the place; a break that cannot be matched is simply not added.
pub fn with_breaks(lrc: &str, words: &str) -> String {
    let source = parse(words).plain;
    // The lines of words, each with whether a verse break comes before it.
    let mut lines: Vec<(String, bool)> = Vec::new();
    let mut gap = false;
    for line in source.lines() {
        if line.trim().is_empty() {
            gap = true;
        } else {
            lines.push((line_key(line), gap));
            gap = false;
        }
    }
    let mut next = 0;
    let mut out = String::new();
    for line in lrc.lines().filter(|l| !l.trim().is_empty()) {
        let key = line_key(&parse(line).plain);
        let found =
            (next..lines.len().min(next + 8)).find(|&i| !key.is_empty() && lines[i].0 == key);
        if let Some(i) = found {
            if !out.is_empty() && lines[next..=i].iter().any(|l| l.1) {
                out.push('\n');
            }
            next = i + 1;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn any_timestamp_line(raw: &str) -> bool {
    raw.trim_start()
        .strip_prefix('[')
        .and_then(|b| b.split_once(']'))
        .is_some_and(|(inside, _)| timestamp(inside).is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_time_stamps_in_every_common_precision() {
        assert_eq!(timestamp("01:23.45"), Some(83_450));
        assert_eq!(timestamp("00:00.5"), Some(500));
        assert_eq!(timestamp("12:00.123"), Some(720_123));
        assert_eq!(timestamp("03:07"), Some(187_000));
        assert_eq!(timestamp("00:61.00"), None);
        assert_eq!(timestamp("ar:Name"), None);
        assert_eq!(timestamp("00:01.1234"), None);
    }

    #[test]
    fn synced_lyrics_are_ordered_and_have_plain_text() {
        let lyrics = parse(
            "[ti:Song]\n[ar:Band]\n[00:12.00]Second\n[00:05.50]First\n[00:30.00][01:00.00]Chorus\n",
        );
        assert_eq!(
            lyrics
                .synced
                .iter()
                .map(|l| (l.milliseconds, l.text.as_str()))
                .collect::<Vec<_>>(),
            [
                (5_500, "First"),
                (12_000, "Second"),
                (30_000, "Chorus"),
                (60_000, "Chorus")
            ]
        );
        assert_eq!(lyrics.plain, "First\nSecond\nChorus\nChorus");
    }

    #[test]
    fn plain_text_stays_plain_and_keeps_blank_lines_between_verses() {
        let lyrics = parse("Verse one line\nanother line\n\nVerse two\r\nlast\r\n");
        assert!(lyrics.synced.is_empty());
        assert_eq!(
            lyrics.plain,
            "Verse one line\nanother line\n\nVerse two\nlast"
        );
    }

    #[test]
    fn offsets_and_word_timings_are_handled() {
        let lyrics =
            parse("[offset:+500]\n[00:10.00]<00:10.00>Hello <00:10.50>world\n[00:00.20]Early\n");
        assert_eq!(
            lyrics.synced[0],
            SyncedLine {
                milliseconds: 0,
                text: "Early".into()
            }
        );
        assert_eq!(
            lyrics.synced[1],
            SyncedLine {
                milliseconds: 9_500,
                text: "Hello world".into()
            }
        );
    }

    #[test]
    fn a_blank_line_is_a_verse_break_and_never_a_timed_line() {
        // Stamped blank lines (as downloaded lyrics have them), unstamped ones (as the editor saves them), and doubled ones.
        for text in [
            "[00:01.00]one\n[00:02.00]two\n[00:03.00]\n[00:09.00]three\n[00:20.00]\n",
            "[00:01.00]one\n[00:02.00]two\n\n\n[00:09.00]three\n",
        ] {
            let lyrics = parse(text);
            assert_eq!(
                lyrics
                    .synced
                    .iter()
                    .map(|l| (l.milliseconds, l.text.as_str()))
                    .collect::<Vec<_>>(),
                [(1_000, "one"), (2_000, "two"), (9_000, "three")],
                "{text:?}"
            );
            assert_eq!(lyrics.plain, "one\ntwo\n\nthree", "{text:?}");
        }
        assert!(parse("[00:01.00]\n[00:02.00]\n").synced.is_empty());
        let notes = parse("[00:01.00]\u{266a}\n[00:05.00](Instrumental)\n");
        assert_eq!(notes.synced.len(), 2, "music notes and labels are timed");
    }

    #[test]
    fn verse_breaks_are_put_back_into_new_timing() {
        let words = "[Verse 1]\nOne, one\nTwo two\n\n[Chorus]\nThree three\n\nFour four";
        let timed =
            "[00:01.00]One one\n[00:02.00]Two two\n[00:03.00]Three three\n[00:04.00]Four four\n";
        let woven = with_breaks(timed, words);
        assert_eq!(
            woven,
            "[00:01.00]One one\n[00:02.00]Two two\n\n[00:03.00]Three three\n\n[00:04.00]Four four\n"
        );
        assert_eq!(
            parse(&woven).plain,
            "One one\nTwo two\n\nThree three\n\nFour four"
        );
        assert_eq!(parse(&woven).synced.len(), 4);
        assert_eq!(with_breaks(timed, "something else entirely"), timed);
    }

    #[test]
    fn junk_and_empty_input_are_harmless() {
        assert_eq!(parse(""), Lyrics::default());
        assert_eq!(parse("\n\n   \n"), Lyrics::default());
        let odd = parse("[unterminated\n[99:99.99]bad time\n[00:01.00]");
        assert!(odd.synced.iter().all(|l| l.milliseconds == 1_000));
    }
}
