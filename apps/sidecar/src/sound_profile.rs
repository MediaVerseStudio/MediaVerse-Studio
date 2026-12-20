//! What a song sounds like, as a short row of numbers, so the Auto-DJ can find songs that sound alike (D237). Measured in the same pass as the loudness
//! (`loudness_job`), from sound that is already decoded. The measurements are the usual ones of music information retrieval, the same families that the
//! open-source analysers bliss and Essentia use: timbre (mel-frequency cepstral coefficients), brightness, noisiness, how busy and how regular the beat is, and
//! the tempo. Written from the textbook definitions; the Fourier transform is `rustfft`, which the lyric engine already uses.
//!
//! The numbers mean nothing on their own: `nearest` first brings each to the spread it has over the whole library, then compares songs by distance.

use rustfft::{Fft, FftPlanner, num_complex::Complex32};
use std::sync::{Arc, OnceLock};

const RATE: f32 = 44_100.0;
const FRAME: usize = 2048;
const HOP: usize = 1024;
const BINS: usize = FRAME / 2;
/// How much of a song is listened to, from its middle: an intro or a fade-out says little about it.
const SECONDS: usize = 90;
/// A song shorter than this has no profile.
const LEAST_SECONDS: usize = 8;
const MELS: usize = 40;
const CEPSTRA: usize = 12;

/// Raise this when the measuring changes: profiles made by another version are measured again by the next library scan, and never compared.
pub const VERSION: i64 = 1;
pub const LENGTH: usize = 11 + 2 * CEPSTRA;

/// How much each number counts, after it is brought to the library's spread. The groups (beat, colour, timbre) are given about the same say whatever the
/// number of values in them.
fn weight(i: usize) -> f32 {
    match i {
        0 | 1 => 0.5,                 // the tempo, as a place on a circle
        2 => 0.5,                     // how clear the beat is
        3 => 1.0,                     // how busy
        4 | 5 => 0.5,                 // loud and soft parts; change in busyness
        6 | 8 => 1.0,                 // brightness, noisiness
        7 | 9 | 10 => 0.5,            // how the brightness moves, roll-off, bass
        i if i < 11 + CEPSTRA => 0.6, // timbre
        _ => 0.3,                     // how the timbre moves
    }
}

struct Tables {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    /// For each mel band: its first bin and its weights.
    mels: Vec<(usize, Vec<f32>)>,
    /// cosines[c][band]: the discrete cosine transform that turns band levels into cepstral coefficients 1 to `CEPSTRA`.
    cosines: Vec<Vec<f32>>,
}

fn tables() -> &'static Tables {
    static TABLES: OnceLock<Tables> = OnceLock::new();
    TABLES.get_or_init(|| {
        let mel = |hz: f32| 2595.0 * (1.0 + hz / 700.0).log10();
        let hz = |mel: f32| 700.0 * (10f32.powf(mel / 2595.0) - 1.0);
        let (low, high) = (mel(40.0), mel(14_000.0));
        let edge =
            |i: usize| hz(low + (high - low) * i as f32 / (MELS + 1) as f32) * FRAME as f32 / RATE;
        let mels = (0..MELS)
            .map(|b| {
                let (left, centre, right) = (edge(b), edge(b + 1), edge(b + 2));
                let first = left.ceil() as usize;
                let mut weights: Vec<f32> = (first..=(right as usize).min(BINS - 1))
                    .map(|k| {
                        let k = k as f32;
                        ((k - left) / (centre - left))
                            .min((right - k) / (right - centre))
                            .max(0.0)
                    })
                    .collect();
                // The lowest bands are narrower than one bin: they take the nearest.
                if weights.iter().sum::<f32>() <= 0.0 {
                    return (centre.round() as usize, vec![1.0]);
                }
                let sum: f32 = weights.iter().sum();
                weights.iter_mut().for_each(|w| *w /= sum);
                (first, weights)
            })
            .collect();
        Tables {
            fft: FftPlanner::new().plan_fft_forward(FRAME),
            window: (0..FRAME)
                .map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / FRAME as f32).cos())
                .collect(),
            mels,
            cosines: (1..=CEPSTRA)
                .map(|c| {
                    (0..MELS)
                        .map(|b| {
                            (std::f32::consts::PI * c as f32 * (b as f32 + 0.5) / MELS as f32).cos()
                                * (2.0 / MELS as f32).sqrt()
                        })
                        .collect()
                })
                .collect(),
        }
    })
}

fn mean(values: &[f32]) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    values.iter().sum::<f32>() / values.len() as f32
}

fn spread(values: &[f32]) -> f32 {
    let average = mean(values);
    (values.iter().map(|v| (v - average).powi(2)).sum::<f32>() / values.len().max(1) as f32).sqrt()
}

/// The tempo in beats a minute and how clear the beat is (0 to 1), from how strongly the sound starts anew in each frame: the delay at which that curve
/// best repeats itself. Tempos near 120 are gently preferred, as listeners do.
fn tempo(onsets: &[f32]) -> Option<(f32, f32)> {
    let frames_a_minute = RATE * 60.0 / HOP as f32;
    let average = mean(onsets);
    let curve: Vec<f32> = onsets.iter().map(|v| v - average).collect();
    let energy: f32 = curve.iter().map(|v| v * v).sum();
    if energy <= f32::EPSILON {
        return None;
    }
    let repeat = |lag: usize| -> f32 {
        curve[lag..]
            .iter()
            .zip(&curve)
            .map(|(a, b)| a * b)
            .sum::<f32>()
            / energy
    };
    let (shortest, longest) = (
        (frames_a_minute / 200.0) as usize,
        (frames_a_minute / 50.0) as usize,
    );
    if curve.len() < longest * 2 {
        return None;
    }
    let (lag, _, clarity) = (shortest..=longest)
        .map(|lag| {
            let value = repeat(lag);
            let away = (frames_a_minute / lag as f32 / 120.0).log2();
            (lag, value * (-0.5 * away * away).exp(), value)
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))?;
    // Between two delays: the top of the curve through the best one and its neighbours.
    let (before, at, after) = (repeat(lag - 1), repeat(lag), repeat(lag + 1));
    let bend = before - 2.0 * at + after;
    let nudge = if bend < 0.0 {
        (0.5 * (before - after) / bend).clamp(-0.5, 0.5)
    } else {
        0.0
    };
    Some((
        frames_a_minute / (lag as f32 + nudge),
        clarity.clamp(0.0, 1.0),
    ))
}

/// The profile of packed 44.1 kHz stereo samples (as `decode_file` gives them), or `None` for a song too short or too quiet to say anything about.
pub fn measure(samples: &[u32]) -> Option<Vec<f32>> {
    let rate = RATE as usize;
    if samples.len() < LEAST_SECONDS * rate {
        return None;
    }
    let length = samples.len().min(SECONDS * rate);
    let start = (samples.len() - length) / 2;
    let mono: Vec<f32> = samples[start..start + length]
        .iter()
        .map(|&s| (f32::from(s as u16 as i16) + f32::from((s >> 16) as u16 as i16)) / 65_536.0)
        .collect();

    let t = tables();
    let mut buffer = vec![Complex32::default(); FRAME];
    let mut scratch = vec![Complex32::default(); t.fft.get_inplace_scratch_len()];
    let mut power = vec![0f32; BINS];
    let mut before: Option<Vec<f32>> = None;
    let (mut onsets, mut levels, mut centres, mut noise, mut rolloffs, mut bass) =
        (vec![], vec![], vec![], vec![], vec![], vec![]);
    let mut cepstra: Vec<Vec<f32>> = vec![vec![]; CEPSTRA];

    for frame in mono.windows(FRAME).step_by(HOP) {
        for ((slot, &s), &w) in buffer.iter_mut().zip(frame).zip(&t.window) {
            *slot = Complex32::new(s * w, 0.0);
        }
        t.fft.process_with_scratch(&mut buffer, &mut scratch);
        for (p, c) in power.iter_mut().zip(&buffer) {
            *p = c.norm_sqr();
        }
        let bands: Vec<f32> = t
            .mels
            .iter()
            .map(|(first, weights)| {
                let energy: f32 = weights
                    .iter()
                    .zip(&power[*first..])
                    .map(|(w, p)| w * p)
                    .sum();
                10.0 * (energy + 1e-7).log10()
            })
            .collect();
        // Only rises count: a note starting, not one dying away.
        onsets.push(before.as_ref().map_or(0.0, |last| {
            bands
                .iter()
                .zip(last)
                .map(|(a, b)| (a - b).max(0.0))
                .sum::<f32>()
                / MELS as f32
        }));
        let level =
            10.0 * (frame.iter().map(|s| s * s).sum::<f32>() / FRAME as f32 + 1e-12).log10();
        if level > -60.0 {
            let total: f32 = power[1..].iter().sum::<f32>() + 1e-12;
            let bin = RATE / FRAME as f32;
            let centre = power
                .iter()
                .enumerate()
                .map(|(k, p)| k as f32 * bin * p)
                .sum::<f32>()
                / total;
            let mut sum = 0.0;
            let edge = power[1..]
                .iter()
                .position(|p| {
                    sum += p;
                    sum >= 0.85 * total
                })
                .unwrap_or(BINS - 2)
                + 1;
            let logs = power[1..].iter().map(|p| (p + 1e-12).ln()).sum::<f32>() / (BINS - 1) as f32;
            levels.push(level);
            centres.push(centre.max(20.0).log2());
            rolloffs.push((edge as f32 * bin).log2());
            noise.push(logs - (total / (BINS - 1) as f32).ln());
            let low = (150.0 / bin) as usize;
            bass.push(10.0 * ((power[1..=low].iter().sum::<f32>() + 1e-12) / total).log10());
            for (list, cosines) in cepstra.iter_mut().zip(&t.cosines) {
                list.push(bands.iter().zip(cosines).map(|(b, c)| b * c).sum());
            }
        }
        before = Some(bands);
    }
    if levels.len() < 100 {
        return None; // silence, all but
    }
    let (speed, clarity) = tempo(&onsets).unwrap_or((120.0, 0.0));
    // Half and double time are hard to tell apart (for people too), so the tempo is a place on a circle that comes round once for each doubling.
    let turn = 2.0 * std::f32::consts::PI * speed.log2();
    let mut out = vec![
        turn.cos(),
        turn.sin(),
        clarity,
        mean(&onsets),
        spread(&levels),
        spread(&onsets),
        mean(&centres),
        spread(&centres),
        mean(&noise),
        mean(&rolloffs),
        mean(&bass),
    ];
    out.extend(cepstra.iter().map(|c| mean(c)));
    out.extend(cepstra.iter().map(|c| spread(c)));
    out.iter().all(|v| v.is_finite()).then_some(out)
}

pub fn to_bytes(profile: &[f32]) -> Vec<u8> {
    profile.iter().flat_map(|v| v.to_le_bytes()).collect()
}

pub fn from_bytes(bytes: &[u8]) -> Option<Vec<f32>> {
    let (values, rest) = bytes.as_chunks::<4>();
    let profile: Vec<f32> = values.iter().map(|b| f32::from_le_bytes(*b)).collect();
    (rest.is_empty() && profile.len() == LENGTH && profile.iter().all(|v| v.is_finite()))
        .then_some(profile)
}

/// The `count` songs that sound most like `path`, nearest first (not the song itself). Empty when it has no profile.
pub fn nearest(songs: &[(String, Vec<f32>)], path: &str, count: usize) -> Vec<String> {
    let Some((_, seed)) = songs.iter().find(|(p, _)| p == path) else {
        return Vec::new();
    };
    // Each number is divided by its spread over the library, so that hertz and decibels can be compared.
    let scale: Vec<f32> = (0..LENGTH)
        .map(|i| {
            let column: Vec<f32> = songs.iter().map(|(_, v)| v[i]).collect();
            weight(i) / spread(&column).max(1e-4)
        })
        .collect();
    let mut found: Vec<(f32, &String)> = songs
        .iter()
        .filter(|(p, _)| p != path)
        .map(|(p, v)| {
            let distance = v
                .iter()
                .zip(seed)
                .zip(&scale)
                // One very unusual number should not rule a song out by itself.
                .map(|((a, b), s)| ((a - b) * s).clamp(-3.0, 3.0).powi(2))
                .sum();
            (distance, p)
        })
        .collect();
    found.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(b.1)));
    found
        .into_iter()
        .take(count)
        .map(|(_, p)| p.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack(value: f32) -> u32 {
        let s = (value.clamp(-1.0, 1.0) * 32_767.0) as i16 as u16;
        u32::from(s) | (u32::from(s) << 16)
    }

    /// `seconds` of short notes of `hertz` at `bpm`, with a bright (many overtones) or a dull sound.
    fn notes(hertz: f32, bpm: f32, bright: bool, seconds: usize) -> Vec<u32> {
        let beat = RATE * 60.0 / bpm;
        (0..seconds * RATE as usize)
            .map(|n| {
                let into = n as f32 % beat / RATE;
                let tone: f32 = (1..=if bright { 20 } else { 1 })
                    .map(|h| {
                        (2.0 * std::f32::consts::PI * hertz * h as f32 * n as f32 / RATE).sin()
                            / h as f32
                    })
                    .sum();
                pack(0.4 * tone * (-into * 12.0).exp())
            })
            .collect()
    }

    fn speed_of(profile: &[f32]) -> f32 {
        profile[1].atan2(profile[0])
    }

    #[test]
    fn the_beat_is_found_and_half_time_counts_as_the_same() {
        let circle = |bpm: f32| {
            let turn = 2.0 * std::f32::consts::PI * bpm.log2();
            turn.sin().atan2(turn.cos())
        };
        for bpm in [84.0, 100.0, 120.0, 140.0] {
            let found = measure(&notes(440.0, bpm, true, 30)).unwrap();
            let away = (speed_of(&found) - circle(bpm)).sin().abs();
            assert!(away < 0.15, "{bpm}: {away}");
            assert!(found[2] > 0.5, "a steady beat is clear: {}", found[2]);
        }
        assert!((circle(70.0) - circle(140.0)).abs() < 1e-3);
    }

    #[test]
    fn brightness_is_told_apart_and_volume_is_not() {
        let dull = measure(&notes(220.0, 110.0, false, 20)).unwrap();
        let bright = measure(&notes(220.0, 110.0, true, 20)).unwrap();
        assert!(bright[6] > dull[6] + 0.5, "{} {}", bright[6], dull[6]);
        let loud = notes(220.0, 110.0, true, 20);
        let soft: Vec<u32> = loud
            .iter()
            .map(|&s| pack(f32::from(s as u16 as i16) / 32_768.0 * 0.5))
            .collect();
        let soft = measure(&soft).unwrap();
        assert!((soft[6] - bright[6]).abs() < 0.05);
    }

    #[test]
    fn short_and_silent_songs_have_none() {
        assert_eq!(measure(&notes(440.0, 120.0, true, 3)), None);
        assert_eq!(measure(&vec![0; 30 * RATE as usize]), None);
    }

    #[test]
    fn a_profile_survives_being_stored_and_damage_is_refused() {
        let profile = measure(&notes(330.0, 100.0, true, 12)).unwrap();
        assert_eq!(profile.len(), LENGTH);
        let bytes = to_bytes(&profile);
        assert_eq!(from_bytes(&bytes), Some(profile));
        assert_eq!(from_bytes(&bytes[..bytes.len() - 1]), None);
        assert_eq!(from_bytes(&[]), None);
        assert_eq!(from_bytes(&[0xFF; LENGTH * 4]), None, "not a number");
    }

    #[test]
    fn the_nearest_songs_are_the_ones_that_sound_alike() {
        let song = |name: &str, hertz, bpm, bright| {
            (
                name.to_owned(),
                measure(&notes(hertz, bpm, bright, 20)).unwrap(),
            )
        };
        let songs = vec![
            song("bright a", 440.0, 120.0, true),
            song("dull a", 200.0, 84.0, false),
            song("bright b", 450.0, 122.0, true),
            song("dull b", 205.0, 86.0, false),
        ];
        assert_eq!(nearest(&songs, "bright a", 1), ["bright b"]);
        assert_eq!(nearest(&songs, "dull b", 1), ["dull a"]);
        assert_eq!(nearest(&songs, "dull b", 9).len(), 3);
        assert!(nearest(&songs, "unknown", 5).is_empty());
    }
}
