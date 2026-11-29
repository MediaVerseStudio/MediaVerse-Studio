import assert from "node:assert/strict";
import test from "node:test";
import { type Invoke, removeBlankTimes } from "./blank-timing.ts";

const songs = (n: number): string[] => Array.from({ length: n }, (_, i) => `M:\\${i}.mp3`);

test("the library is cleaned a few songs at a time under one batch, and the outcome is added up", async () => {
  const calls: Record<string, unknown>[] = [];
  const order: string[] = [];
  const invoke = (async (_command: string, args: { paths: string[] }) => {
    calls.push(args);
    order.push("remove");
    const results = args.paths.map((path, i) => (i === 0 ? { path, removed: 0, error: "in use" } : i === 1 ? { path, removed: 0, left: "why" } : i === 2 ? { path, removed: 0 } : { path, removed: 3 }));
    return { results };
  }) as unknown as Invoke;
  const result = await removeBlankTimes(invoke, songs(25), "blank-7", () => order.push("before"), () => undefined, () => false);
  assert.deepEqual(calls.map((c) => c.batch), ["blank-7", "blank-7", "blank-7"]);
  assert.deepEqual(order.slice(0, 2), ["before", "remove"], "the player lets go of the files first");
  assert.deepEqual([result.done, result.songs, result.lines, result.left.length, result.failed.length], [25, 16, 48, 3, 3]);
});

test("it stops when told, and a request that fails ends the run with its reason", async () => {
  let asked = 0;
  const working = (async () => {
    asked += 1;
    return { results: [] };
  }) as unknown as Invoke;
  const stopped = await removeBlankTimes(working, songs(30), "blank-7", () => undefined, () => undefined, () => asked >= 1);
  assert.deepEqual([stopped.done, stopped.stopped], [10, true]);
  const broken = (async () => {
    throw new Error("the drive is gone");
  }) as unknown as Invoke;
  const failed = await removeBlankTimes(broken, songs(30), "blank-7", () => undefined, () => undefined, () => false);
  assert.deepEqual([failed.error, failed.done], ["the drive is gone", 0]);
});
