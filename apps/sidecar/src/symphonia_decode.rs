//! Decoding an audio file to a 16-bit PCM WAV on systems without built-in decoders (Linux): the same job as
//! `windows_decode.rs`, done by Symphonia (pure Rust, MPL-2.0; D137). It reads AAC and ALAC in M4A, FLAC, WAV, Ogg
//! Vorbis and MP3. WMA and Opus cannot be read and are reported for that song alone.
//!
//! Anything doubtful is an error, never a worse copy: a damaged part stops the conversion instead of being left out, and
//! HE-AAC (whose upper half of the sound Symphonia cannot rebuild) is refused.

use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::Path;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::codecs::audio::well_known::CODEC_ID_AAC;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

/// HE-AAC stores its lower half as ordinary AAC at half the sample rate, so at most 24 kHz. Ordinary AAC music is 32 kHz or more.
const HIGHEST_HE_AAC_CORE: u32 = 24_000;

fn wav_header(rate: u32, channels: u16, data: u32) -> Vec<u8> {
    let block = channels * 2;
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(36 + data).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes());
    h.extend_from_slice(&channels.to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes());
    h.extend_from_slice(&(rate * u32::from(block)).to_le_bytes());
    h.extend_from_slice(&block.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data.to_le_bytes());
    h
}

/// Writes the first audio stream of `source` to `wav` as 16-bit PCM at its own sample rate and channel count.
/// Returns the length in milliseconds.
pub fn decode_to_wav(source: &Path, wav: &Path) -> Result<u64, String> {
    let extension = source
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(extension.as_str(), "wma" | "opus") {
        return Err(format!(
            "{} files cannot be converted on Linux",
            extension.to_ascii_uppercase()
        ));
    }
    let cannot_read = |e: Error| format!("this kind of file cannot be read: {e}");
    let file = std::fs::File::open(source).map_err(|e| format!("could not read the file: {e}"))?;
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    hint.with_extension(&extension);
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            stream,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(cannot_read)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or("the file has no sound that can be read")?;
    let track_id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or("the file has no sound that can be read")?;
    let is_aac = params.codec == CODEC_ID_AAC;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(cannot_read)?;

    let io = |e: std::io::Error| format!("could not write the temporary WAV: {e}");
    let mut out = BufWriter::new(std::fs::File::create(wav).map_err(io)?);
    let mut shape: Option<(u32, u16)> = None;
    let mut bytes: u64 = 0;
    let mut samples: Vec<i16> = Vec::new();
    let mut raw: Vec<u8> = Vec::new();
    while let Some(packet) = format
        .next_packet()
        .map_err(|e| format!("decoding stopped: {e}"))?
    {
        if packet.track_id != track_id {
            continue;
        }
        let decoded = decoder
            .decode(&packet)
            .map_err(|e| format!("decoding stopped: {e}"))?;
        if decoded.frames() == 0 {
            continue;
        }
        let rate = decoded.spec().rate();
        let channels = decoded.spec().channels().count();
        if channels == 0 || channels > 8 || !(8_000..=384_000).contains(&rate) {
            return Err(format!(
                "unexpected sound format ({channels} channels at {rate} Hz)"
            ));
        }
        if is_aac && rate <= HIGHEST_HE_AAC_CORE {
            return Err("HE-AAC files cannot be converted on Linux".to_owned());
        }
        let now = (rate, channels as u16);
        match shape {
            None => {
                out.write_all(&wav_header(now.0, now.1, 0)).map_err(io)?;
                shape = Some(now);
            }
            Some(before) if before != now => {
                return Err("the sound format changes inside the file".to_owned());
            }
            Some(_) => {}
        }
        decoded.copy_to_vec_interleaved(&mut samples);
        raw.clear();
        raw.extend(samples.iter().flat_map(|s| s.to_le_bytes()));
        out.write_all(&raw).map_err(io)?;
        bytes += raw.len() as u64;
        if bytes > u64::from(u32::MAX - 64) {
            return Err("the song is too long to convert in one piece".to_owned());
        }
    }
    let Some((rate, channels)) = shape else {
        return Err("no sound was decoded".to_owned());
    };
    out.seek(SeekFrom::Start(0)).map_err(io)?;
    out.write_all(&wav_header(rate, channels, bytes as u32))
        .map_err(io)?;
    out.flush().map_err(io)?;
    Ok(bytes * 1000 / (u64::from(rate) * u64::from(channels) * 2))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wav_comes_through_sample_for_sample() {
        let base = std::env::temp_dir().join(format!("mv-symphonia-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let (from, to) = (base.join("in.wav"), base.join("out.wav"));
        let samples: Vec<u32> = (0..44_100u32).map(|i| i.wrapping_mul(2_654_435)).collect();
        let mut bytes = Vec::new();
        mediaverse_ripper::wav::write_wav(&mut bytes, &samples).unwrap();
        std::fs::write(&from, &bytes).unwrap();
        assert_eq!(decode_to_wav(&from, &to).unwrap(), 1000);
        assert_eq!(std::fs::read(&to).unwrap()[44..], bytes[44..]);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn what_cannot_be_read_is_an_error() {
        let base = std::env::temp_dir().join(format!("mv-symphonia-bad-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        for name in ["a.wma", "a.opus", "a.m4a", "a.flac"] {
            let file = base.join(name);
            std::fs::write(&file, b"this is not music at all").unwrap();
            assert!(
                decode_to_wav(&file, &base.join("out.wav")).is_err(),
                "{name}"
            );
        }
        let _ = std::fs::remove_dir_all(&base);
    }
}
