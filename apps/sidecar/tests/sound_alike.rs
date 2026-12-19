//! How well the sound profiles group a real library (development aid, not run by itself): takes songs spread over the library, measures them, and says how often
//! the ten songs nearest to a song, by other artists, carry its genre, against what chance would give. Only reads the files.
//!
//!   MEDIAVERSE_SOUND_LIBRARY=M:\ MEDIAVERSE_SOUND_SONGS=800 cargo test --release -p mediaverse_sidecar --test sound_alike -- --ignored --nocapture

use mediaverse_sidecar::{library_defects::decode_file, sound_profile};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Mutex, mpsc};
use std::time::Instant;

struct Song {
    path: String,
    genre: String,
    artist: String,
    title: String,
}

#[test]
#[ignore = "needs a music library"]
fn songs_that_sound_alike_share_a_genre_more_often_than_chance() {
    let Ok(root) = std::env::var("MEDIAVERSE_SOUND_LIBRARY") else {
        println!("SKIPPED: MEDIAVERSE_SOUND_LIBRARY is not set");
        return;
    };
    let wanted: usize = std::env::var("MEDIAVERSE_SOUND_SONGS")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(800);
    let files = mediaverse_library_filesystem::scan_music_collection(Path::new(&root)).unwrap();
    let step = (files.len() / wanted.max(1)).max(1);
    let chosen: Vec<String> = files
        .into_iter()
        .step_by(step)
        .map(|t| t.source_uri)
        .collect();
    let (next, decoding, measuring) = (AtomicUsize::new(0), AtomicU64::new(0), AtomicU64::new(0));
    let (send, receive) = mpsc::channel();
    let send = Mutex::new(send);
    std::thread::scope(|scope| {
        for _ in 0..8 {
            let send = send.lock().unwrap().clone();
            let (next, decoding, measuring, chosen) = (&next, &decoding, &measuring, &chosen);
            scope.spawn(move || {
                while let Some(path) = chosen.get(next.fetch_add(1, Ordering::Relaxed)) {
                    let begun = Instant::now();
                    let Ok(samples) = decode_file(Path::new(path)) else {
                        continue;
                    };
                    let decoded = Instant::now();
                    let profile = sound_profile::measure(&samples);
                    decoding.fetch_add((decoded - begun).as_millis() as u64, Ordering::Relaxed);
                    measuring.fetch_add(decoded.elapsed().as_millis() as u64, Ordering::Relaxed);
                    let tags = mediaverse_metadata_tags::read_track_metadata(Path::new(path)).ok();
                    if let (Some(profile), Some(tags)) = (profile, tags) {
                        let song = Song {
                            path: path.clone(),
                            genre: tags.genre.unwrap_or_default().to_lowercase(),
                            artist: tags.artist.unwrap_or_default().to_lowercase(),
                            title: tags.title.unwrap_or_default(),
                        };
                        send.send((song, profile)).unwrap();
                    }
                }
            });
        }
    });
    drop(send);
    let (mut songs, mut profiles) = (HashMap::new(), Vec::new());
    for (song, profile) in receive {
        profiles.push((song.path.clone(), profile));
        songs.insert(song.path.clone(), song);
    }
    let n = profiles.len();
    println!(
        "{n} songs; per song: {} ms reading and decoding, {} ms measuring",
        decoding.load(Ordering::Relaxed) / n as u64,
        measuring.load(Ordering::Relaxed) / n as u64
    );

    let (mut hits, mut tries, mut chance) = (0f64, 0f64, 0f64);
    for (path, _) in &profiles {
        let song = &songs[path];
        if song.genre.is_empty() {
            continue;
        }
        let others: Vec<&Song> = songs
            .values()
            .filter(|s| s.artist != song.artist && !s.genre.is_empty())
            .collect();
        chance += others.iter().filter(|s| s.genre == song.genre).count() as f64
            / others.len().max(1) as f64;
        let near: Vec<&Song> = sound_profile::nearest(&profiles, path, n)
            .iter()
            .map(|p| &songs[p])
            .filter(|s| s.artist != song.artist && !s.genre.is_empty())
            .take(10)
            .collect();
        hits += near.iter().filter(|s| s.genre == song.genre).count() as f64 / 10.0;
        tries += 1.0;
    }
    let (found, by_chance) = (hits / tries, chance / tries);
    println!(
        "same genre among the ten nearest: {:.1} % (by chance {:.1} %)",
        found * 100.0,
        by_chance * 100.0
    );
    for (path, _) in profiles.iter().step_by((n / 12).max(1)) {
        let name = |p: &str| {
            format!(
                "{} - {} [{}]",
                songs[p].artist, songs[p].title, songs[p].genre
            )
        };
        println!("\n{}", name(path));
        for p in sound_profile::nearest(&profiles, path, 4) {
            println!("    {}", name(&p));
        }
    }
    assert!(found > by_chance * 1.2);
}
