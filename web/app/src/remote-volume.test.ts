import assert from "node:assert/strict";
import { test } from "node:test";
import { RemoteVolume, SETTLE_MS, START_LIMIT, startLimit, UNMUTE_FALLBACK } from "./remote-volume.ts";

function make() {
  const sent: number[] = [];
  const clock = { at: 10_000 };
  return { sent, clock, volume: new RemoteVolume((level) => sent.push(level), () => clock.at) };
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

test("mute and sound on return to the device's own level", () => {
  const { sent, volume } = make();
  volume.report(0.25);
  volume.toggleMute();
  volume.toggleMute();
  assert.deepEqual(sent, [0, 0.25]);
});

test("a device found silent comes on quietly", () => {
  const { sent, volume } = make();
  volume.report(0);
  volume.toggleMute();
  assert.deepEqual(sent, [UNMUTE_FALLBACK]);
});

test("an older reading just after a change does not undo it; a later one counts", () => {
  const { clock, volume } = make();
  volume.report(0.2);
  volume.set(0.4);
  volume.report(0.2);
  assert.equal(volume.level, 0.4);
  clock.at += SETTLE_MS;
  volume.report(0.3);
  assert.equal(volume.level, 0.3);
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
  const volume = new RemoteVolume(() => {}, () => 10_000, (level) => kept.push(level));
  volume.report(0.12);
  volume.set(0);
  assert.deepEqual(kept, [0.12]);
});
