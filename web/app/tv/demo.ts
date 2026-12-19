// Built-in offline sample library for first-time TV exploration and Samsung Seller Office QA testing.
// All artists, albums, covers, lyrics, and synthesized chord progressions are 100% original to MediaVerse Studio
// (matching tools/demo/demo-library.json) and require zero network access. On Samsung TVs the songs are real MP3 files
// in the app (tv/public/samples, made from buildSampleWav by tools/demo/make-tv-samples.mjs): ordinary files are
// the safest thing to play across Tizen versions (blob: addresses also played on Tizen 9; others are untried, D234).

import type { TrackLyrics } from "../src/lyrics-format.ts";
import type { ServerPlaylist } from "./api.ts";
import type { ServerTrack } from "./library.ts";

export type DemoLibrary = {
  tracks: ServerTrack[];
  playlists: ServerPlaylist[];
  audioUrl(trackId: string): string | null;
  coverUrl(coverKey: string): string | null;
  lyrics(trackId: string): TrackLyrics;
  dispose(): void;
};

export type DemoAlbumSpec = {
  key: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  colors: [string, string, string];
  motif: "moon" | "bloom" | "orbit" | "waves" | "grid" | "burst";
  tracks: Array<{
    title: string;
    seconds: number;
    seed: number;
    syncedLines?: string[];
    plainText?: string;
  }>;
};

export const DEMO_ALBUMS: DemoAlbumSpec[] = [
  {
    key: "demo:night-ferry",
    artist: "Copper Lantern",
    album: "Night Ferry",
    year: 2019,
    genre: "Indie Rock",
    colors: ["#0e1a2b", "#e2793a", "#f6d2a2"],
    motif: "moon",
    tracks: [
      {
        title: "Night Ferry",
        seconds: 46,
        seed: 0,
        syncedLines: [
          "The harbour hums a lullaby tonight",
          "Every window wears a little light",
          "We bought two tickets with our last few coins",
          "And let the river carry what it joins",
          "Oh, the night ferry, take us slow",
          "Past the cranes and the city glow",
          "If the morning never comes",
          "We'll be singing with the engine drums",
          "Hold on to the far shore hope",
          "Oh, the night ferry, take us home",
        ],
      },
      { title: "Harbour Lights", seconds: 38, seed: 1 },
      { title: "Paper Boats", seconds: 42, seed: 2 },
    ],
  },
  {
    key: "demo:slow-bloom",
    artist: "The Velvet Orchard",
    album: "Slow Bloom",
    year: 2017,
    genre: "Dream Pop",
    colors: ["#1d1030", "#d76b9a", "#9fd3e6"],
    motif: "bloom",
    tracks: [
      {
        title: "Slow Bloom",
        seconds: 44,
        seed: 3,
        syncedLines: [
          "Morning spills like honey on the floor",
          "You leave the radio playing by the door",
          "Nothing hurries in the garden light",
          "Everything is opening just right",
          "Slow bloom, slow bloom",
          "Colour filling up the room",
          "Take your time, take your time",
          "Every petal falls in rhyme",
        ],
      },
      { title: "Petals on the Stereo", seconds: 36, seed: 4 },
      { title: "Lilac Hour", seconds: 40, seed: 5 },
    ],
  },
  {
    key: "demo:low-orbit",
    artist: "Juniper Static",
    album: "Low Orbit",
    year: 2020,
    genre: "Electronic",
    colors: ["#050b14", "#3aa6a0", "#e8f4f2"],
    motif: "orbit",
    tracks: [
      { title: "Low Orbit", seconds: 40, seed: 6 },
      { title: "Satellite Hearts", seconds: 38, seed: 7 },
      { title: "Solar Wind", seconds: 44, seed: 8 },
    ],
  },
  {
    key: "demo:saltwater-hymns",
    artist: "Harbor & Pine",
    album: "Saltwater Hymns",
    year: 2016,
    genre: "Folk",
    colors: ["#10262e", "#5fa69c", "#efe6d2"],
    motif: "waves",
    tracks: [
      {
        title: "The Lighthouse Keeper",
        seconds: 44,
        seed: 9,
        plainText: [
          "He climbs the stairs at the edge of the day",
          "Ninety-nine steps and a word to pray",
          "He winds the lamp and he wipes the glass",
          "And waits for the fishing boats to pass",
          "",
          "Keep the light, keep the light",
          "Somebody's coming home tonight",
          "Through the black and the rolling white",
          "Keep the light",
        ].join("\n"),
      },
      { title: "Driftwood", seconds: 36, seed: 10 },
      { title: "Gulls Over the Bay", seconds: 40, seed: 11 },
    ],
  },
  {
    key: "demo:neon-tides",
    artist: "Midnight Arcade",
    album: "Neon Tides",
    year: 2018,
    genre: "Synthwave",
    colors: ["#12051f", "#ff3fa4", "#38d6ff"],
    motif: "grid",
    tracks: [
      { title: "Neon Tides", seconds: 42, seed: 12 },
      { title: "Night Drive '86", seconds: 38, seed: 13 },
      { title: "Outrun the Dawn", seconds: 40, seed: 14 },
    ],
  },
  {
    key: "demo:sugar-radio",
    artist: "Paper Comet Club",
    album: "Sugar Radio",
    year: 2015,
    genre: "Power Pop",
    colors: ["#f6c445", "#e2453a", "#1d1a3a"],
    motif: "burst",
    tracks: [
      {
        title: "Sugar Radio",
        seconds: 42,
        seed: 15,
        syncedLines: [
          "Turn the dial until the static clears",
          "Every chorus sounding bright and near",
          "Windows down along the avenue",
          "Every track is playing just for you",
          "Sugar radio, loud and clear",
          "Best transmission of the year",
          "Stay tuned in until the lights go low",
          "Sing along to Sugar Radio",
        ],
      },
      { title: "Sneakers and Starlight", seconds: 36, seed: 16 },
      { title: "Saturday Superstar", seconds: 38, seed: 17 },
    ],
  },
];

const SAMPLE_RATE = 22050;

/** A sample song's file in the app, relative to the page. */
export function sampleFile(albumKey: string, trackNumber: number): string {
  return `samples/${albumKey.replace(/^demo:/, "")}-${trackNumber}.mp3`;
}

/** Synthesizes a 16-bit mono PCM WAV buffer with warm chords and a soft rhythmic pulse. */
export function buildSampleWav(seconds: number, seed: number): Uint8Array {
  const count = Math.max(1, Math.round(seconds * SAMPLE_RATE));
  const dataBytes = count * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const writeStr = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i += 1) bytes[offset + i] = value.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  const roots = [220, 196, 174.61, 246.94, 207.65, 185];
  const root = roots[seed % roots.length];
  const progression = [
    [1, 1.25, 1.5],
    [0.8909, 1.122, 1.3348],
    [0.749, 0.9439, 1.1225],
    [0.8409, 1.0595, 1.26],
  ];
  const bpm = 88 + ((seed * 11) % 44);
  const beat = 60 / bpm;
  const fade = Math.min(2, seconds / 8);

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const chord = progression[Math.floor(t / (beat * 4)) % progression.length];
    let sample = 0;
    for (const ratio of chord) {
      sample += Math.sin(2 * Math.PI * root * ratio * t) * 0.17;
      sample += Math.sin(2 * Math.PI * root * ratio * 2 * t) * 0.04;
    }
    const inBeat = (t % beat) / beat;
    sample += Math.sin(2 * Math.PI * 58 * t) * Math.exp(-inBeat * 16) * 0.5;
    sample *= 0.58 + 0.42 * Math.exp(-inBeat * 3.5);
    const edge = Math.min(1, t / fade, (seconds - t) / fade);
    const pcm = Math.max(-32767, Math.min(32767, Math.round(sample * edge * 12500)));
    view.setInt16(44 + i * 2, pcm, true);
  }
  return bytes;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildCoverSvg(album: DemoAlbumSpec): string {
  const [c0, c1, c2] = album.colors;
  let art = "";
  if (album.motif === "moon") {
    art = `<circle cx="320" cy="185" r="88" fill="${c2}" opacity="0.9"/><circle cx="352" cy="166" r="76" fill="${c0}"/><path d="M0 355 Q130 320 260 355 T512 350 L512 512 L0 512 Z" fill="${c1}" opacity="0.65"/>`;
  } else if (album.motif === "bloom") {
    art = `<circle cx="256" cy="210" r="118" fill="${c1}" opacity="0.45"/><circle cx="195" cy="240" r="90" fill="${c2}" opacity="0.42"/><circle cx="315" cy="240" r="90" fill="${c1}" opacity="0.55"/>`;
  } else if (album.motif === "orbit") {
    art = `<ellipse cx="256" cy="220" rx="185" ry="62" transform="rotate(-18 256 220)" fill="none" stroke="${c1}" stroke-width="10" opacity="0.8"/><circle cx="256" cy="220" r="64" fill="${c2}" opacity="0.9"/><circle cx="408" cy="176" r="16" fill="${c1}"/>`;
  } else if (album.motif === "waves") {
    art = `<path d="M0 240 Q128 190 256 240 T512 240 L512 512 L0 512 Z" fill="${c1}" opacity="0.55"/><path d="M0 305 Q128 255 256 305 T512 305 L512 512 L0 512 Z" fill="${c2}" opacity="0.4"/>`;
  } else if (album.motif === "grid") {
    art = `<circle cx="256" cy="190" r="102" fill="url(#g1)"/><path d="M0 310 H512 M0 355 H512 M0 405 H512 M0 460 H512 M128 310 L40 512 M256 310 L256 512 M384 310 L472 512" stroke="${c2}" stroke-width="4" opacity="0.7"/>`;
  } else {
    art = `<polygon points="256,66 294,176 410,176 316,244 352,354 256,286 160,354 196,244 102,176 218,176" fill="${c1}" opacity="0.85"/><circle cx="256" cy="218" r="46" fill="${c2}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><linearGradient id="g0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c0}"/><stop offset="100%" stop-color="${c1}"/></linearGradient><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${c2}"/><stop offset="100%" stop-color="${c1}"/></linearGradient></defs><rect width="512" height="512" fill="url(#g0)"/>${art}<rect x="0" y="372" width="512" height="140" fill="rgba(10,8,7,0.58)"/><text x="34" y="428" fill="#f7f2ec" font-family="Segoe UI, sans-serif" font-size="34" font-weight="700">${escapeXml(album.album)}</text><text x="34" y="472" fill="#e5d8cc" font-family="Segoe UI, sans-serif" font-size="24">${escapeXml(album.artist)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildTimedLyrics(lines: string[], seconds: number): TrackLyrics {
  const startMs = 2000;
  const endMs = Math.max(startMs + 4000, (seconds - 4) * 1000);
  const step = (endMs - startMs) / Math.max(1, lines.length);
  return {
    plain: lines.join("\n"),
    synced: true,
    lines: lines.map((text, index) => ({ ms: Math.round(startMs + index * step), text })),
    source: "tag",
  };
}

/** `packaged`: play the MP3 files in the app; otherwise songs are made in memory (Google TV, whose app leaves the files out). */
export function createDemoLibrary(packaged = false): DemoLibrary {
  const tracks: ServerTrack[] = [];
  const trackMeta = new Map<string, { seconds: number; seed: number; lyrics: TrackLyrics; file: string }>();
  const covers = new Map<string, string>();
  const audioUrls = new Map<string, string>();

  for (const album of DEMO_ALBUMS) {
    covers.set(album.key, buildCoverSvg(album));
    album.tracks.forEach((spec, idx) => {
      const id = `${album.key}:${idx + 1}`;
      tracks.push({
        id,
        title: spec.title,
        artist: album.artist,
        album: album.album,
        album_artist: album.artist,
        genre: album.genre,
        year: album.year,
        track_number: idx + 1,
        cover_key: album.key,
        folder: album.album,
      });
      const lyrics: TrackLyrics = spec.syncedLines
        ? buildTimedLyrics(spec.syncedLines, spec.seconds)
        : spec.plainText
          ? { plain: spec.plainText, synced: false, lines: [], source: "tag" }
          : { plain: null, synced: false, lines: [], source: null };
      trackMeta.set(id, { seconds: spec.seconds, seed: spec.seed, lyrics, file: sampleFile(album.key, idx + 1) });
    });
  }

  const playlists: ServerPlaylist[] = [
    {
      id: "demo:sing-along",
      name: "Sing-Along Picks (With Lyrics)",
      updated_at: 1,
      ids: ["demo:night-ferry:1", "demo:slow-bloom:1", "demo:sugar-radio:1", "demo:saltwater-hymns:1"],
    },
    {
      id: "demo:evening",
      name: "Evening Mix",
      updated_at: 2,
      ids: ["demo:low-orbit:1", "demo:neon-tides:1", "demo:night-ferry:2", "demo:slow-bloom:2"],
    },
  ];

  return {
    tracks,
    playlists,
    audioUrl(trackId: string): string | null {
      const existing = audioUrls.get(trackId);
      if (existing) return existing;
      const meta = trackMeta.get(trackId);
      if (!meta) return null;
      if (packaged) return meta.file;
      const wav = buildSampleWav(meta.seconds, meta.seed);
      const blob = new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" });
      const created = URL.createObjectURL(blob);
      audioUrls.set(trackId, created);
      return created;
    },
    coverUrl(coverKey: string): string | null {
      return covers.get(coverKey) ?? null;
    },
    lyrics(trackId: string): TrackLyrics {
      return trackMeta.get(trackId)?.lyrics ?? { plain: null, synced: false, lines: [], source: null };
    },
    dispose(): void {
      for (const url of audioUrls.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke failure.
        }
      }
      audioUrls.clear();
    },
  };
}
