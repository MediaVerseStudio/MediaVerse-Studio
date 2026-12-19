import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildSampleWav, createDemoLibrary } from "./demo.ts";

test("buildSampleWav generates a valid 16-bit mono PCM WAV header and body", () => {
  const wav = buildSampleWav(2, 0);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(String.fromCharCode(...wav.slice(8, 16)), "WAVEfmt ");
  assert.equal(String.fromCharCode(...wav.slice(36, 40)), "data");
  assert.equal(wav.length, 44 + 2 * 22050 * 2);
});

test("createDemoLibrary exposes albums, covers, playlists, synced and plain lyrics, and audio URLs", () => {
  const lib = createDemoLibrary();
  try {
    assert.equal(lib.tracks.length, 18);
    assert.equal(lib.playlists.length, 2);

    const first = lib.tracks[0];
    assert.equal(first.title, "Night Ferry");
    assert.ok(lib.coverUrl(first.cover_key)?.startsWith("data:image/svg+xml"));

    const synced = lib.lyrics("demo:night-ferry:1");
    assert.equal(synced.synced, true);
    assert.ok(synced.lines.length >= 8);
    assert.ok(synced.lines[0].ms > 0);

    const plain = lib.lyrics("demo:saltwater-hymns:1");
    assert.equal(plain.synced, false);
    assert.ok(plain.plain && plain.plain.includes("Keep the light"));

    const instrumental = lib.lyrics("demo:low-orbit:1");
    assert.equal(instrumental.plain, null);
    assert.equal(instrumental.lines.length, 0);

    const url = lib.audioUrl(first.id);
    assert.ok(url && url.startsWith("blob:"));
    assert.equal(lib.audioUrl(first.id), url); // cached
  } finally {
    lib.dispose();
  }
});

test("on a Samsung TV every sample song is an MP3 file in the app, not a blob address", () => {
  const lib = createDemoLibrary(true);
  for (const track of lib.tracks) {
    const url = lib.audioUrl(track.id);
    assert.match(url ?? "", /^samples\/[a-z-]+-\d\.mp3$/);
    const bytes = readFileSync(new URL(`./public/${url}`, import.meta.url));
    assert.ok(bytes.length > 100_000, `${url} is too short`);
    assert.ok(bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0, `${url} is not an MP3`);
  }
});
