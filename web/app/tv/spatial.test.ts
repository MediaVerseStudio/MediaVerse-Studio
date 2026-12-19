import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOf, directionOf, edgeScroll, nextInDirection, type Box } from "./spatial.ts";

const box = (left: number, top: number, width = 100, height = 100): Box => ({ left, top, width, height });

// A 3 x 2 grid of tiles 100 px square with 20 px gaps.
const grid = [box(0, 0), box(120, 0), box(240, 0), box(0, 120), box(120, 120), box(240, 120)];

test("moves within a grid", () => {
  assert.equal(nextInDirection(grid[0], grid, "right"), 1);
  assert.equal(nextInDirection(grid[1], grid, "down"), 4);
  assert.equal(nextInDirection(grid[4], grid, "left"), 3);
  assert.equal(nextInDirection(grid[5], grid, "up"), 2);
});

test("at the first row the page goes back to the top, at the last to the end, and the item stays in sight", () => {
  const area = { top: 120, height: 960 };
  const rows = [box(0, 200), box(0, 400), box(0, 600)];
  const others = (i: number): Box[] => rows.filter((_, n) => n !== i);
  assert.equal(edgeScroll(rows[0], others(0), area, 400, 900), 0);
  assert.equal(edgeScroll(rows[1], others(1), area, 400, 900), null, "in the middle nothing moves");
  assert.equal(edgeScroll(rows[2], others(2), area, 400, 700), 700);
  assert.equal(edgeScroll(rows[0], others(0), area, 800, 900), null, "too far down to be seen from the top");
  assert.equal(edgeScroll(rows[2], others(2), area, 0, 900), null, "too far up to be seen from the end");
  assert.equal(edgeScroll(rows[0], [box(120, 200), ...others(0)], area, 400, 900), 0, "beside it is the same row");
});

test("nothing beyond the edge", () => {
  assert.equal(nextInDirection(grid[2], grid, "right"), -1);
  assert.equal(nextInDirection(grid[0], grid, "up"), -1);
});

test("a short last row: down from the last column goes to the nearest tile below", () => {
  const items = [box(0, 0), box(120, 0), box(240, 0), box(0, 120)];
  assert.equal(nextInDirection(items[2], items, "down"), 3);
});

test("an aligned item wins over a nearer diagonal one", () => {
  // From a wide menu bar item, down to the tile under it rather than a closer one off to the side.
  const from = box(500, 0, 200, 50);
  const items = [box(300, 60, 100, 100), box(550, 200, 100, 100)];
  assert.equal(nextInDirection(from, items, "down"), 1);
});

test("hidden (zero-size) items are skipped", () => {
  assert.equal(nextInDirection(grid[0], [box(120, 0, 0, 0), grid[2]], "right"), 1);
});

test("remote keys", () => {
  assert.equal(directionOf({ keyCode: 37 }), "left");
  assert.equal(directionOf({ key: "ArrowDown" }), "down");
  assert.equal(directionOf({ key: "a" }), null);
  assert.equal(commandOf({ keyCode: 10009 }), "back");
  assert.equal(commandOf({ keyCode: 10252 }), "playPause");
  assert.equal(commandOf({ key: "Enter", keyCode: 13 }), "ok");
  assert.equal(commandOf({ key: "MediaTrackNext" }), "next");
  assert.equal(commandOf({ key: "x" }), null);
});
