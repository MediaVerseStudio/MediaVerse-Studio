import assert from "node:assert/strict";
import { test } from "node:test";
import { BadSongs, STOP_AFTER } from "./bad-songs.ts";

const bad = (track: string, extra: Partial<{ from: number; heard: number; queued: number; hasNext: boolean }> = {}) => ({ track, from: 0, heard: 0, queued: 20, hasNext: true, ...extra });

test("one bad song is skipped", () => {
  assert.deepEqual(new BadSongs<string>().failed(bad("a")), { act: "skip" });
});

test("several in a row stop the music, back where the trouble began", () => {
  const songs = new BadSongs<string>();
  assert.deepEqual(songs.failed(bad("s1", { from: 42 })), { act: "skip" });
  for (let n = 2; n < STOP_AFTER; n += 1) assert.deepEqual(songs.failed(bad(`s${n}`)), { act: "skip" });
  assert.deepEqual(songs.failed(bad("s5")), { act: "stop", track: "s1", from: 42 });
  assert.deepEqual(songs.failed(bad("s1")), { act: "skip" }, "a new try starts a new count");
});

test("a song that played, or one the person chose, starts the count again", () => {
  const songs = new BadSongs<string>();
  for (let n = 0; n < STOP_AFTER - 1; n += 1) songs.failed(bad("x"));
  songs.reset();
  assert.deepEqual(songs.failed(bad("y")), { act: "skip" });
  for (let n = 0; n < 30; n += 1) assert.deepEqual(songs.failed(bad("cut short", { heard: 60 })), { act: "skip" }, "each was heard for a while");
});

test("a short queue on repeat ends once every song has failed, and one song alone is never repeated", () => {
  const songs = new BadSongs<string>();
  assert.deepEqual(songs.failed(bad("a", { queued: 2 })), { act: "skip" });
  assert.deepEqual(songs.failed(bad("b", { queued: 2 })), { act: "stop", track: "a", from: 0 });
  assert.deepEqual(new BadSongs<string>().failed(bad("a", { queued: 1 })), { act: "stay" });
});

test("the last song of the queue stays on the screen", () => {
  assert.deepEqual(new BadSongs<string>().failed(bad("z", { hasNext: false })), { act: "stay" });
});
