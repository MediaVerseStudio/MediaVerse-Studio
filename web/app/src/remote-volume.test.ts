import assert from "node:assert/strict";
import { test } from "node:test";
import { HOLD_MS, RemoteVolume, START_LIMIT, startLimit, UNMUTE_FALLBACK } from "./remote-volume.ts";

/** A device that answers only when told to. */
function make(remember: (level: number) => void = () => {}) {
  const sent: number[] = [];
  const waiting: Array<{ ok: () => void; refuse: () => void }> = [];
  const clock = { at: 10_000 };
  const volume = new RemoteVolume(
    (level) => {
      sent.push(level);
      return new Promise<void>((resolve, reject) => waiting.push({ ok: resolve, refuse: () => reject(new Error("no")) }));
    },
    () => clock.at,
    remember,
  );
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const answer = async (ok = true) => {
    const next = waiting.shift()!;
    if (ok) next.ok();
    else next.refuse();
    await settle();
  };
  return { sent, clock, volume, answer };
}

test("nothing is sent until the device has said its volume", () => {
  const { sent, volume } = make();
  volume.set(1);
  volume.toggleMute();
  assert.deepEqual(sent, []);
  assert.equal(volume.known, false);
});

test("taking up the device's volume sends nothing back to it", () => {
  const { sent, volume } = make();
  volume.report(0.15);
  assert.equal(volume.level, 0.15);
  assert.deepEqual(sent, []);
});

test("mute and sound on return to the device's own level", async () => {
  const { sent, volume, answer } = make();
  volume.report(0.25);
  volume.toggleMute();
  await answer();
  volume.toggleMute();
  assert.deepEqual(sent, [0, 0.25]);
});

test("a device found silent comes on quietly", () => {
  const { sent, volume } = make();
  volume.report(0);
  volume.toggleMute();
  assert.deepEqual(sent, [UNMUTE_FALLBACK]);
});

test("changes go one at a time, and only the newest of those waiting", async () => {
  const { sent, volume, answer } = make();
  volume.report(0.3);
  for (const level of [0.29, 0.28, 0.27, 0.26]) volume.set(level);
  assert.deepEqual(sent, [0.29]);
  await answer();
  assert.deepEqual(sent, [0.29, 0.26]);
  await answer();
  assert.deepEqual(sent, [0.29, 0.26]);
});

test("old readings do not move the slider while it is being changed; later ones count", async () => {
  const { clock, volume, answer } = make();
  volume.report(0.2);
  volume.set(0.4);
  clock.at += 10 * HOLD_MS;
  volume.report(0.2); // the device has still not answered
  assert.equal(volume.level, 0.4);
  await answer();
  clock.at += HOLD_MS - 1;
  volume.report(0.2);
  assert.equal(volume.level, 0.4);
  clock.at += 1;
  volume.report(0.3); // changed with the device's own remote
  assert.equal(volume.level, 0.3);
});

test("a refused change lets the device correct the slider at once", async () => {
  const { volume, answer } = make();
  volume.report(0.2);
  volume.set(0.4);
  await answer(false);
  volume.report(0.2);
  assert.equal(volume.level, 0.2);
});

test("nothing waiting is sent after the cast ends", async () => {
  const { sent, volume, answer } = make();
  volume.report(0.2);
  volume.set(0.3);
  volume.set(0.4);
  volume.close();
  await answer();
  assert.deepEqual(sent, [0.3]);
});

test("levels stay within 0 to 1 and unknown readings are ignored", () => {
  const { sent, volume } = make();
  volume.report(-1);
  assert.equal(volume.known, false);
  volume.report(0.95);
  volume.set(1.4);
  assert.deepEqual(sent, [1]);
});

test("a new cast starts at 20% at most, or at the lower level used last time", () => {
  assert.equal(startLimit(null), START_LIMIT);
  assert.equal(startLimit(0.5), START_LIMIT);
  assert.equal(startLimit(0.08), 0.08);
  assert.equal(startLimit(0), START_LIMIT);
});

test("levels heard on the device are remembered, silence is not", () => {
  const kept: number[] = [];
  const { volume } = make((level) => kept.push(level));
  volume.report(0.12);
  volume.set(0);
  assert.deepEqual(kept, [0.12]);
});
