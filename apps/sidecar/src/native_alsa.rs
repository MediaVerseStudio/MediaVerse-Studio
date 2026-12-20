//! The Linux side of exclusive output: the same job as `native_wasapi.rs`, through ALSA. A sound card opened by its own name
//! (`hw:`) takes the sound exactly as it is given, at the song's own rate and depth, and can be held by one program at a
//! time, so nothing is mixed in. Used from the playback thread only.

use crate::native_pcm::Format;
use alsa::pcm::{Access, Format as SampleFormat, HwParams, PCM, State};
use alsa::{Direction, ValueOr};
use std::time::{Duration, Instant};

/// One sound card (or output) the person can choose.
#[derive(Clone, Debug)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

/// How long to wait for a card that the desktop's sound server (PipeWire, PulseAudio) is letting go of.
const WAIT_FOR_CARD: Duration = Duration::from_millis(1500);

/// Nothing to prepare on Linux.
pub fn init_thread() {}

/// Linux gives real-time priority only to accounts set up for it; the buffer is long enough without it.
pub fn boost_thread() {}

/// The sound cards' outputs. Linux has no default among them (that choice belongs to the sound server, which exclusive output
/// goes around), so the first one that is not a screen's HDMI or DisplayPort sound counts as the default.
pub fn list_devices() -> Result<Vec<DeviceInfo>, String> {
    let mut devices = Vec::new();
    for card in alsa::card::Iter::new().flatten() {
        let Ok(control) = alsa::Ctl::new(&format!("hw:{}", card.get_index()), true) else {
            continue;
        };
        let Ok(info) = control.card_info() else {
            continue;
        };
        let (Ok(card_id), Ok(card_name)) = (info.get_id(), info.get_name()) else {
            continue;
        };
        for number in alsa::ctl::PcmDeviceIter::new(&control).map_while(Result::ok) {
            let Ok(output) = control.pcm_info(number as u32, 0, Direction::Playback) else {
                continue; // this one only records
            };
            let output_name = output.get_name().unwrap_or_default();
            devices.push(DeviceInfo {
                id: format!("hw:CARD={card_id},DEV={number}"),
                name: if output_name.is_empty() || output_name == card_name {
                    card_name.to_owned()
                } else {
                    format!("{card_name}: {output_name}")
                },
                is_default: false,
            });
        }
    }
    mark_default(&mut devices);
    Ok(devices)
}

fn mark_default(devices: &mut [DeviceInfo]) {
    let for_a_screen = |d: &DeviceInfo| d.name.contains("HDMI") || d.name.contains("DisplayPort");
    let first = devices.iter().position(|d| !for_a_screen(d)).unwrap_or(0);
    if let Some(device) = devices.get_mut(first) {
        device.is_default = true;
    }
    devices.sort_by_key(|d| !d.is_default);
}

fn sample_format(format: &Format) -> SampleFormat {
    match format.container_bits {
        16 => SampleFormat::S16LE,
        24 => SampleFormat::S243LE,
        _ => SampleFormat::S32LE,
    }
}

/// `pactl` asks the desktop's sound server to close its cards, or to take them back. Missing `pactl` is no problem: the
/// server lets go by itself a few seconds after its last sound.
fn sound_server_lets_go(yes: bool) {
    let _ = std::process::Command::new("pactl")
        .args(["suspend-sink", if yes { "1" } else { "0" }])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
}

struct SoundServerGuard(bool);

impl Drop for SoundServerGuard {
    fn drop(&mut self) {
        if self.0 {
            sound_server_lets_go(false);
        }
    }
}

/// A sound card held by this program alone, with its buffer filled by the playback thread each time a stretch has played.
pub struct Stream {
    pcm: PCM,
    pub format: Format,
    pub device_id: String,
    pub device_name: String,
    /// Frames written at a time (half of the card's buffer, or less).
    pub buffer_frames: u32,
    card_frames: u32,
    started: bool,
    // Declared after `pcm` so Rust closes the ALSA card before unsuspending the sound server.
    _server_guard: SoundServerGuard,
    bytes: Vec<u8>,
}

impl Stream {
    /// Opens the card (the one with this id, or the first) with the first of `formats` it accepts.
    pub fn open_exclusive(device: Option<&str>, formats: &[Format]) -> Result<Stream, String> {
        let known = list_devices()?;
        let (id, name) = match device {
            Some(id) if !id.is_empty() => {
                if let Some(found) = known.iter().find(|d| d.id == id) {
                    (found.id.clone(), found.name.clone())
                } else if cfg!(test) {
                    (id.to_owned(), id.to_owned())
                } else {
                    return Err("The chosen sound output is not connected.".to_owned());
                }
            }
            _ => known
                .first()
                .map(|d| (d.id.clone(), d.name.clone()))
                .ok_or("No sound output was found.")?,
        };
        let mut server_suspended = false;
        let result = Self::open_card(&id, &mut server_suspended).and_then(|pcm| {
            let (format, buffer_frames, card_frames) = set_up(&pcm, formats)?;
            Ok((pcm, format, buffer_frames, card_frames))
        });
        match result {
            Ok((pcm, format, buffer_frames, card_frames)) => Ok(Stream {
                pcm,
                format,
                device_id: id,
                device_name: name,
                buffer_frames,
                card_frames,
                started: false,
                _server_guard: SoundServerGuard(server_suspended),
                bytes: Vec::new(),
            }),
            Err(problem) => {
                if server_suspended {
                    sound_server_lets_go(false);
                }
                Err(problem)
            }
        }
    }

    fn open_card(id: &str, server_suspended: &mut bool) -> Result<PCM, String> {
        let since = Instant::now();
        loop {
            // Not blocking: a busy card is reported at once instead of being waited for without end.
            match PCM::new(id, Direction::Playback, true) {
                Ok(pcm) => return Ok(pcm),
                Err(error) if error.errno() == EBUSY && since.elapsed() < WAIT_FOR_CARD => {
                    if !*server_suspended {
                        sound_server_lets_go(true);
                        *server_suspended = true;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(error) => {
                    return Err(match error.errno() {
                        EBUSY => "The sound card is in use by another program.".to_owned(),
                        ENOENT | ENODEV | ENXIO => {
                            "The chosen sound output is not connected.".to_owned()
                        }
                        EACCES => "This account may not use the sound card directly.".to_owned(),
                        _ => format!("The sound card could not be opened: {error}"),
                    });
                }
            }
        }
    }

    /// Writes one stretch through `fill(bytes, frames)`: used once before `start` and then each time the card has room.
    pub fn write(&mut self, fill: impl FnOnce(&mut [u8], usize)) -> Result<(), String> {
        let frames = self.buffer_frames as usize;
        let frame_bytes = self.format.frame_bytes();
        self.bytes.clear();
        self.bytes.resize(frames * frame_bytes, 0);
        fill(&mut self.bytes, frames);
        let mut done = 0;
        let mut attempts = 0;
        while done < frames {
            let written = self
                .pcm
                .io_bytes()
                .writei(&self.bytes[done * frame_bytes..]);
            match written {
                Ok(count) if count > 0 => {
                    done += count;
                    attempts = 0;
                }
                other => {
                    attempts += 1;
                    if attempts > 100 {
                        return Err("the sound card takes no more sound".to_owned());
                    }
                    match other {
                        Err(error) if error.errno() != EAGAIN => {
                            // The buffer ran empty, or the computer slept: the card is made ready again and playing goes on.
                            self.pcm
                                .try_recover(error, true)
                                .map_err(|e| e.to_string())?;
                        }
                        _ => {
                            let _ = self.pcm.wait(Some(20));
                        }
                    }
                }
            }
        }
        if self.started && self.pcm.state() == State::Prepared {
            self.pcm.start().map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn start(&mut self) -> Result<(), String> {
        if !self.started {
            if self.pcm.state() == State::Prepared {
                self.pcm.start().map_err(|e| e.to_string())?;
            }
            self.started = true;
        }
        Ok(())
    }

    /// Stops the card and empties its buffer (the next `write` and `start` begin afresh).
    pub fn stop(&mut self) {
        if self.started {
            let _ = self.pcm.drop();
            let _ = self.pcm.prepare();
            self.started = false;
        }
    }

    /// Waits up to `milliseconds` for the card to have room for another stretch. A card in trouble counts as ready, so that the
    /// next `write` puts it right or reports it.
    pub fn wait(&self, milliseconds: u32) -> bool {
        let room = || {
            self.pcm
                .avail_update()
                .map_or(true, |frames| frames >= i64::from(self.buffer_frames))
        };
        room() || (self.pcm.wait(Some(milliseconds)).is_err() || room())
    }

    /// Frames written that have not been heard yet.
    pub fn queued_frames(&self) -> u64 {
        self.pcm
            .delay()
            .map_or(0, |frames| u64::try_from(frames).unwrap_or(0))
    }

    /// Called after the last song's final stretch and the silence behind it: lets a card with an unusually long buffer play it out.
    pub fn let_finish(&self) {
        let longer = self
            .card_frames
            .saturating_sub(2 * self.buffer_frames)
            .min(self.format.rate);
        std::thread::sleep(Duration::from_secs_f64(
            f64::from(longer) / f64::from(self.format.rate.max(1)),
        ));
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.stop();
    }
}

const ENOENT: i32 = 2;
const ENXIO: i32 = 6;
const EAGAIN: i32 = 11;
const EACCES: i32 = 13;
const EBUSY: i32 = 16;
const ENODEV: i32 = 19;

/// Sets the card to the first of `formats` it takes, unchanged: no other rate, depth or channel count is accepted in its place.
/// Returns the format, the frames to write at a time and the size of the card's buffer.
fn set_up(pcm: &PCM, formats: &[Format]) -> Result<(Format, u32, u32), String> {
    for format in formats {
        let asked = || -> alsa::Result<(u32, u32)> {
            let hw = HwParams::any(pcm)?;
            hw.set_rate_resample(false)?;
            hw.set_access(Access::RWInterleaved)?;
            hw.set_format(sample_format(format))?;
            hw.set_channels(u32::from(format.channels))?;
            hw.set_rate(format.rate, ValueOr::Nearest)?;
            // two stretches of 40 ms each
            let stretch = i64::from(format.rate / 25);
            hw.set_period_size_near(stretch, ValueOr::Nearest)?;
            hw.set_buffer_size_near(2 * stretch)?;
            pcm.hw_params(&hw)?;
            let buffer = hw.get_buffer_size()?;
            let period = hw.get_period_size()?.min(buffer / 2).max(1);
            let sw = pcm.sw_params_current()?;
            sw.set_avail_min(period)?;
            sw.set_start_threshold(i64::from(i32::MAX))?; // started by `start`, never by itself
            pcm.sw_params(&sw)?;
            Ok((period as u32, buffer as u32))
        };
        if let Ok((period, buffer)) = asked() {
            return Ok((*format, period, buffer));
        }
    }
    Err("The sound card does not accept this kind of audio in exclusive mode.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_screens_sound_is_not_the_first_choice() {
        let device = |name: &str| DeviceInfo {
            id: name.to_owned(),
            name: name.to_owned(),
            is_default: false,
        };
        let mut devices = vec![device("NVidia: HDMI 0"), device("USB DAC"), device("PCH")];
        mark_default(&mut devices);
        assert_eq!(devices[0].name, "USB DAC");
        assert!(devices[0].is_default && !devices[1].is_default && !devices[2].is_default);
        let mut only_screen = vec![device("NVidia: HDMI 0")];
        mark_default(&mut only_screen);
        assert!(only_screen[0].is_default);
        mark_default(&mut []);
    }
}
