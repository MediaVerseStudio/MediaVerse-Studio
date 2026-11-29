import assert from "node:assert/strict";
import test from "node:test";
import { type Invoke, checkSongs, reasons, removeBlanks, undoRun } from "./blank-timing.ts";

const songs = (n: number): string[] => Array.from({ length: n }, (_, i) => `M:\\${i}.mp3`);
type Call = { command: string; args: Record<string, unknown> };

/** An `invoke` that records the requests and answers with `answer`. */
function recording(answer: (call: Call) => unknown): { invoke: Invoke; calls: Call[] } {
  const calls: Call[] = [];
  const invoke = (async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    return answer({ command, args });
  }) as Invoke;
  return { invoke, calls };
}

test("the check asks a few songs at a time, adds up what it finds, and stops when told", async () => {
  const { invoke, calls } = recording(({ args }) => ({ songs: [{ path: (args.paths as string[])[0], blanks: 2 }], left: [], unreadable: [] }));
  const seen: number[] = [];
  const result = await checkSongs(invoke, songs(120), (done) => seen.push(done), () => false);
  assert.deepEqual(seen, [50, 100, 120]);
  assert.equal(result.songs.length, 3);
  assert.equal(calls.every((c) => c.command === "blank_timing_check"), true);
  const stopped = await checkSongs(invoke, songs(120), () => undefined, () => calls.length >= 4);
  assert.deepEqual([stopped.checked, stopped.stopped], [50, true]);
});

test("removing gives each request its own batch of the run, lets go of the files first, and reports what failed", async () => {
  const order: string[] = [];
  const { invoke, calls } = recording(({ args }) => {
    order.push("remove");
    return { results: (args.paths as string[]).map((path, i) => (i === 0 ? { path, ok: false, removed: 0, error: "in use" } : { path, ok: true, removed: 3 })) };
  });
  const result = await removeBlanks(invoke, songs(25), "blank-7", () => order.push("before"), () => undefined, () => false);
  assert.deepEqual(calls.map((c) => c.args.batch), ["blank-7-0001", "blank-7-0002", "blank-7-0003"]);
  assert.deepEqual(order.slice(0, 2), ["before", "remove"]);
  assert.deepEqual([result.done.length, result.lines, result.failed.length], [22, 66, 3]);
});

test("a request that fails ends the run with its reason", async () => {
  const { invoke, calls } = recording(() => {
    throw new Error("the drive is gone");
  });
  const result = await removeBlanks(invoke, songs(30), "blank-7", () => undefined, () => undefined, () => false);
  assert.deepEqual([result.error, result.done.length, calls.length], ["the drive is gone", 0, 1]);
});

test("undo goes through the run's batches and can be stopped between them", async () => {
  const { invoke, calls } = recording(() => ({ songs: 2, problems: [] }));
  const run = { run: "blank-7", at: 7, songs: 4, batches: [{ batch: "blank-7-0001", paths: songs(2) }, { batch: "blank-7-0002", paths: songs(2) }] };
  const result = await undoRun(invoke, run, () => undefined, () => undefined, () => calls.length >= 1);
  assert.deepEqual([result.songs, result.stopped, calls[0]!.command, calls[0]!.args.batch], [2, true, "undo_picture_batch", "blank-7-0001"]);
});

test("songs left as they are are counted by reason", () => {
  assert.deepEqual(reasons([{ reason: "a" }, { reason: "b" }, { reason: "a" }]), ["2 songs: a", "1 song: b"]);
});
