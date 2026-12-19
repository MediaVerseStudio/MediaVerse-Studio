import assert from "node:assert/strict";
import { test } from "node:test";
import { WEEK_MS, due, readMemory, toShow, withAnswer } from "./update-notice-logic.ts";

const NOW = 1_800_000_000_000;
const page = "https://mediaverse.studio/download.html";

test("checking is on until it is switched off, and odd saved data is ignored", () => {
  for (const odd of [null, "x", 4, { on: "no", at: "yesterday", found: 7 }]) {
    const memory = readMemory(odd);
    assert.deepEqual([memory.on, memory.at, memory.found], [true, 0, null]);
  }
  assert.equal(readMemory({ on: false }).on, false);
});

test("it asks once a week, again after an update, and never when switched off", () => {
  const asked = withAnswer(readMemory(null), { state: "current", version: "0.9.5", page }, "0.9.5", NOW);
  assert.equal(due(readMemory(null), "0.9.5", NOW), true);
  assert.equal(due(asked, "0.9.5", NOW + WEEK_MS - 1), false);
  assert.equal(due(asked, "0.9.5", NOW + WEEK_MS), true);
  assert.equal(due(asked, "0.9.6", NOW + 1), true);
  assert.equal(due(asked, "0.9.5", NOW - WEEK_MS), true, "the clock was turned back");
  assert.equal(due({ ...asked, on: false }, "0.9.5", NOW + 9 * WEEK_MS), false);
});

test("a newer version is shown until it is put away, installed or checking is switched off", () => {
  const found = withAnswer(readMemory(null), { state: "newer", version: "0.9.6", page }, "0.9.5", NOW);
  assert.equal(toShow(found, "0.9.5"), "0.9.6");
  assert.equal(toShow(found, "0.9.6"), null, "installed since");
  assert.equal(toShow({ ...found, on: false }, "0.9.5"), null);
  const away = { ...found, dismissed: "0.9.6" };
  assert.equal(toShow(away, "0.9.5"), null);
  assert.equal(toShow(withAnswer(away, { state: "newer", version: "0.9.7", page }, "0.9.5", NOW + WEEK_MS), "0.9.5"), "0.9.7");
});

test("no answer changes nothing, so it is asked again", () => {
  const before = readMemory(null);
  assert.equal(withAnswer(before, { state: "unknown", version: null, page }, "0.9.5", NOW), before);
  assert.equal(withAnswer(before, null, "0.9.5", NOW), before);
});
