import assert from "node:assert/strict";
import { test } from "node:test";
import { currentLine, parseLrc, plainLines, shownLines, sortedLines, sourceLabel, stripEnhancedWordTimings } from "./lyrics-format.ts";

const lines = [
  { ms: 1000, text: "one" },
  { ms: 4000, text: "two" },
  { ms: 9000, text: "three" },
];

test("the current line is the last one that has started", () => {
  assert.equal(currentLine(lines, 0), -1);
  assert.equal(currentLine(lines, 999), -1);
  assert.equal(currentLine(lines, 1000), 0);
  assert.equal(currentLine(lines, 3999), 0);
  assert.equal(currentLine(lines, 4000), 1);
  assert.equal(currentLine(lines, 600_000), 2);
  assert.equal(currentLine([], 5000), -1);
});

test("lines are put in time order and plain lyrics keep their verse breaks", () => {
  assert.deepEqual(sortedLines([lines[2], lines[0], lines[1]]).map((l) => l.text), ["one", "two", "three"]);
  assert.deepEqual(plainLines("a\r\nb\n\nc"), ["a", "b", "", "c"]);
});

test("the source is named in words", () => {
  assert.match(sourceLabel("tag"), /tags/);
  assert.match(sourceLabel("lrc_file"), /\.lrc/);
  assert.equal(sourceLabel(null), "");
});

test("players show only the lines of words, with the verse breaks as space before them", () => {
  const timed = [{ ms: 1000, text: "one" }, { ms: 2000, text: "" }, { ms: 9000, text: "two" }, { ms: 12_000, text: "\u266a" }, { ms: 20_000, text: "" }];
  const shown = shownLines(timed);
  assert.deepEqual(shown.map((l) => [l.text, l.gap]), [["one", false], ["two", true], ["\u266a", false]]);
  assert.deepEqual([1500, 5000, 30_000].map((ms) => shown[currentLine(shown, ms)]!.text), ["one", "one", "\u266a"], "a blank line is never the current one");
  assert.deepEqual(shownLines([{ ms: 1000, text: "one" }, { ms: 9000, text: "two" }], "[Verse]\nOne!\n\nTwo").map((l) => l.gap), [false, true], "breaks from the plain words");
  assert.deepEqual(shownLines(shown), shown, "doing it twice changes nothing");
});

test("parseLrc strips BOM, honours [offset:+/-ms], and strips enhanced word timings without losing literal angle brackets", () => {
  const raw = "\uFEFF[00:05.00] <00:05.10>Hello <00:05.50><spoken> <3>\n[00:10.00] Second line\n[offset:+500]\n";
  const parsed = parseLrc(raw);
  assert.equal(parsed.synced, true);
  assert.deepEqual(parsed.lines.map((l) => [l.ms, l.text]), [
    [4500, "Hello <spoken> <3>"],
    [9500, "Second line"],
  ]);
  assert.equal(stripEnhancedWordTimings("a <00:01.20> b <spoken>"), "a b <spoken>");
});
