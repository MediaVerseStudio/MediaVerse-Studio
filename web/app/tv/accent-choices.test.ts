import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCENT_CHOICES, DEFAULT_ACCENT, DEFAULT_SECONDARY, accentChoice, contrastOnDark, inkFor, paletteFromHex, parseHex, secondaryHexFor } from "./accent-choices.ts";

test("there are 22 distinct dual-tone themes, Jellyfin Prism first, each readable on dark obsidian", () => {
  assert.equal(ACCENT_CHOICES.length, 22);
  assert.equal(ACCENT_CHOICES[0].hex, DEFAULT_ACCENT);
  assert.equal(ACCENT_CHOICES[0].secondary, DEFAULT_SECONDARY);
  assert.equal(new Set(ACCENT_CHOICES.map((c) => c.hex)).size, 22);
  assert.equal(new Set(ACCENT_CHOICES.map((c) => c.name)).size, 22);
  for (const choice of ACCENT_CHOICES) {
    assert.ok(contrastOnDark(parseHex(choice.hex)!) >= 4.5, `${choice.name} reads on the dark background`);
    assert.ok(parseHex(choice.secondary) !== null, `${choice.name} has a valid complementary secondary`);
  }
});

test("only offered colours are kept; anything else falls back to Jellyfin Prism", () => {
  assert.equal(accentChoice("#FF2BD6"), "#ff2bd6");
  assert.equal(accentChoice("#FF1E8E"), "#ff1e8e");
  assert.equal(accentChoice("#123456"), DEFAULT_ACCENT);
  assert.equal(accentChoice(null), DEFAULT_ACCENT);
});

test("button ink, complementary secondary, and dual-tone visualizer palette follow the chosen theme", () => {
  assert.equal(inkFor(parseHex("#ffd000")!), "#06070b");
  assert.equal(secondaryHexFor("#ff1e8e"), "#ff7a00");
  assert.equal(secondaryHexFor("#9aa6b8"), "#f59e0b");
  const palette = paletteFromHex("#00b8f0");
  assert.deepEqual(palette.mid, [0, 184, 240]);
  assert.deepEqual(palette.alt, [170, 92, 195]);
  assert.ok(palette.hi[0] > palette.mid[0] && palette.lo[2] < palette.mid[2], "lighter above, darker below");
});
