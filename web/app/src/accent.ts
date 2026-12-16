// The highlight colour (--accent) and complementary secondary (--accent-2) of the desktop app (D72/D232).
// Outside Now Playing they come from the owner's chosen theme (Settings > Display, Jellyfin Prism by default);
// while Now Playing is open they follow the playing album's cover, with the same rule as the TV and phone
// (tv/visuals.ts). Pure apart from `createAccent`, so the rules are tested.

import { DEFAULT_PALETTE, paletteFromPixels, type Rgb } from "../tv/visuals.ts";

import { DEFAULT_ACCENT, inkFor, parseHex, rgbToHex, secondaryFor } from "../tv/accent-choices.ts";

export { DEFAULT_ACCENT, inkFor, parseHex };

export function toHex(rgb: Rgb): string {
  return rgbToHex(rgb);
}

/** The cover's highlight colour (RGBA pixels of a small copy), or null when the cover could not be read. */
export function accentFromPixels(pixels: ArrayLike<number>): Rgb | null {
  const palette = paletteFromPixels(pixels);
  return palette === DEFAULT_PALETTE ? null : palette.mid;
}

/** Sets the page's accent and complementary secondary: the cover's colour while one is given, otherwise the chosen theme. */
export function createAccent(root: HTMLElement = document.documentElement): { setDefault: (hex: string) => void; setCover: (colour: Rgb | null) => void } {
  let chosen = parseHex(DEFAULT_ACCENT)!;
  let cover: Rgb | null = null;
  const apply = (): void => {
    const colour = cover ?? chosen;
    const second = secondaryFor(colour);
    const primaryHex = toHex(colour);
    const secondHex = toHex(second);
    root.style.setProperty("--accent", primaryHex);
    root.style.setProperty("--accent-2", secondHex);
    root.style.setProperty("--accent-grad", `linear-gradient(135deg, ${primaryHex} 0%, ${secondHex} 100%)`);
    root.style.setProperty("--accent-ink", inkFor(colour));
    root.style.setProperty("--accent-soft", `rgba(${colour.map((c) => Math.round(c)).join(", ")}, 0.16)`);
    root.style.setProperty("--accent-line", `rgba(${colour.map((c) => Math.round(c)).join(", ")}, 0.58)`);
  };
  return {
    setDefault(hex) {
      chosen = parseHex(hex) ?? parseHex(DEFAULT_ACCENT)!;
      apply();
    },
    setCover(colour) {
      cover = colour;
      apply();
    },
  };
}

/** A small copy of a loaded cover image, read for its colour (null if it cannot be read). */
export function coverAccent(image: HTMLImageElement): Rgb | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) return null;
    pen.drawImage(image, 0, 0, 32, 32);
    return accentFromPixels(pen.getImageData(0, 0, 32, 32).data);
  } catch {
    return null;
  }
}
