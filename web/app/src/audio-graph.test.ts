import assert from "node:assert/strict";
import { test } from "node:test";
import { EQ_BANDS, EQ_LIMIT_DB, cleanEq, createAudioGraph, dbToGain, eqPreampDb, settleWithin } from "./audio-graph.ts";

test("the equalizer setting is cleaned: ten bands, whole decibels, within the limit, off by default", () => {
  const empty = cleanEq(null);
  assert.equal(empty.on, false);
  assert.equal(empty.gains.length, EQ_BANDS.length);
  assert.ok(empty.gains.every((g) => g === 0));
  const odd = cleanEq({ on: true, gains: [30, -30, 2.6, "x", null, 1] });
  assert.equal(odd.on, true);
  assert.deepEqual(odd.gains.slice(0, 6), [EQ_LIMIT_DB, -EQ_LIMIT_DB, 3, 0, 0, 1]);
  assert.equal(odd.gains.length, EQ_BANDS.length);
});

test("decibels become the multiplier a gain node takes", () => {
  assert.equal(dbToGain(0), 1);
  assert.ok(Math.abs(dbToGain(-6.0206) - 0.5) < 1e-4);
  assert.ok(Math.abs(dbToGain(20) - 10) < 1e-9);
});

test("equalizer pre-amp attenuates headroom when bands boost positively", () => {
  assert.equal(eqPreampDb({ on: false, gains: [10, 4] }), 0);
  assert.equal(eqPreampDb({ on: true, gains: [-4, 0, -2] }), 0);
  assert.equal(eqPreampDb({ on: true, gains: [12, 4, -2] }), -6);
});

/** Stands in for Chromium's AudioContext as it behaves when another program takes the sound card exclusively (Electron 45, measured 2026-12-17). */
class FakeContext extends EventTarget {
  state: "running" | "suspended" = "running";
  held = false; // the card is taken by another program
  wedged = false; // a resume() was tried while the card was taken: plain resume() never settles after that
  calls: string[] = [];
  currentTime = 0;
  destination = {};
  private node(): unknown {
    const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
    return new Proxy({ connect() {} }, { get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : (t[k] = param())) });
  }
  createGain() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createDynamicsCompressor() { return this.node(); }
  createAnalyser() { return this.node(); }
  createMediaElementSource() { return this.node(); }
  takeCard(): void {
    this.held = true;
    this.state = "suspended";
    this.dispatchEvent(new Event("error"));
  }
  suspend(): Promise<void> {
    this.calls.push("suspend");
    this.wedged = false;
    this.state = "suspended";
    return Promise.resolve();
  }
  resume(): Promise<void> {
    this.calls.push("resume");
    if (this.held) {
      this.wedged = true;
      this.dispatchEvent(new Event("error"));
      return new Promise(() => undefined);
    }
    if (this.wedged) return new Promise(() => undefined);
    this.state = "running";
    return Promise.resolve();
  }
}

function withFakeContext(run: (ctx: FakeContext) => Promise<void>): Promise<void> {
  const g = globalThis as unknown as { AudioContext?: unknown };
  const before = g.AudioContext;
  let made: FakeContext | null = null;
  g.AudioContext = class {
    constructor() {
      made = new FakeContext();
      return made;
    }
  };
  // the graph makes its context on first wake; the test reaches it through this stand-in
  const live = () => made as unknown as Record<string | symbol, unknown>;
  const ctx = new Proxy({} as FakeContext, {
    get: (_t, k) => {
      const value = live()[k];
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(live()) : value;
    },
    set: (_t, k, value) => {
      live()[k] = value;
      return true;
    },
  });
  return run(ctx).finally(() => {
    g.AudioContext = before;
  });
}

test("settleWithin waits for the promise, or gives up after the time, and never rejects", async () => {
  let done = false;
  await settleWithin(Promise.reject(new Error("x")), 1000).then(() => (done = true));
  assert.ok(done);
  const start = Date.now();
  await settleWithin(new Promise(() => undefined), 30);
  assert.ok(Date.now() - start >= 25);
});

test("after the card was taken exclusively and let go, revive brings the output back (suspend, then resume)", () =>
  withFakeContext(async (ctx) => {
    const graph = createAudioGraph();
    graph.wake();
    assert.equal(ctx.state, "running");
    ctx.takeCard();
    ctx.held = false; // the program lets the card go
    await graph.revive();
    assert.equal(ctx.state, "running");
    assert.deepEqual(ctx.calls.slice(-2), ["suspend", "resume"]);
  }));

test("a resume tried while the card was still held does not leave the output silent once revive runs", () =>
  withFakeContext(async (ctx) => {
    const graph = createAudioGraph();
    graph.wake();
    ctx.takeCard();
    graph.wake(); // the next song starts before the card is let go: this attempt cannot work
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(ctx.wedged, "the early attempt ran while the card was held");
    ctx.held = false;
    await graph.revive();
    assert.equal(ctx.state, "running");
  }));

test("revive leaves a running output alone", () =>
  withFakeContext(async (ctx) => {
    const graph = createAudioGraph();
    graph.wake();
    ctx.calls.length = 0;
    await graph.revive();
    assert.deepEqual(ctx.calls, []);
  }));
