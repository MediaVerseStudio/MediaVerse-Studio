// The highlight themes to choose from (D72/D75/D232), shared by the desktop, TV and phone apps: 22 curated
// dual-tone palettes (primary highlight + automatic complementary secondary) engineered for crisp OLED obsidian
// dark screens. Jellyfin Prism (cyan -> purple) comes first as the default, followed by Zune Pulse (pink -> orange),
// Industrial Steel (gunmetal -> tungsten amber), Brushed Silver (chrome -> platinum), and 18 punchy neon/Metro
// pairings. Each app keeps its own choice (desktop Settings > Display; TV and phone Settings), and the in-app
// prism logo recolors live with --accent and --accent-2.

import { hslToRgb, type Palette, type Rgb } from "./visuals.ts";

export type AccentChoice = {
  readonly hex: string;
  readonly secondary: string;
  readonly name: string;
};

export const DEFAULT_ACCENT = "#00b8f0";
export const DEFAULT_SECONDARY = "#aa5cc3";

/** In two rows of eleven: flagship looks (Jellyfin, Zune, Industrial, Silver) followed by punchy Metro/Zune spectrum. */
export const ACCENT_CHOICES: readonly AccentChoice[] = [
  { hex: "#00b8f0", secondary: "#aa5cc3", name: "Jellyfin Prism" },
  { hex: "#ff1e8e", secondary: "#ff7a00", name: "Zune Pulse" },
  { hex: "#9aa6b8", secondary: "#f59e0b", name: "Industrial Steel" },
  { hex: "#eef2f7", secondary: "#8a96a8", name: "Brushed Silver" },
  { hex: "#ff5e00", secondary: "#ff007a", name: "Solar Flare" },
  { hex: "#ff9500", secondary: "#ff2d55", name: "Mango Sunset" },
  { hex: "#ffd000", secondary: "#ff5500", name: "Cyber Gold" },
  { hex: "#b8ff00", secondary: "#00e5a0", name: "Acid Lime" },
  { hex: "#00e676", secondary: "#00d2ff", name: "Hyper Green" },
  { hex: "#2bf0b5", secondary: "#3b82f6", name: "Aurora Mint" },
  { hex: "#00e5cc", secondary: "#7c4dff", name: "Deep Teal" },
  { hex: "#00e5ff", secondary: "#2979ff", name: "Electric Cyan" },
  { hex: "#29b6f6", secondary: "#9c4dff", name: "Metro Azure" },
  { hex: "#3d8bff", secondary: "#00e5ff", name: "Cobalt Wave" },
  { hex: "#8c6eff", secondary: "#00d4ff", name: "Indigo Neon" },
  { hex: "#b26bff", secondary: "#00b8f0", name: "Jellyfin Orchid" },
  { hex: "#d54cff", secondary: "#ff2e93", name: "Plasma Violet" },
  { hex: "#ff2bd6", secondary: "#5b6cff", name: "Hot Magenta" },
  { hex: "#ff3898", secondary: "#8b5cf6", name: "Neon Berry" },
  { hex: "#ff4d6d", secondary: "#ff9e00", name: "Coral Pulse" },
  { hex: "#ff3b5c", secondary: "#ff7b00", name: "Crimson Laser" },
  { hex: "#cbd5e1", secondary: "#64748b", name: "Titanium Slate" },
];

/** "#rrggbb" (any case) as a colour, or null. */
export function parseHex(value: unknown): Rgb | null {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) return null;
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

/** One of the offered colours (lower case), or the default for anything else. */
export function accentChoice(value: unknown): string {
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  return ACCENT_CHOICES.find((c) => c.hex === lower)?.hex ?? DEFAULT_ACCENT;
}

/** The full paired theme entry for `value`, or the default entry. */
export function accentPair(value: unknown): AccentChoice {
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  return ACCENT_CHOICES.find((c) => c.hex === lower) ?? ACCENT_CHOICES[0];
}

/** Harmonious complementary secondary colour for any RGB (e.g., extracted from an album cover in Now Playing). */
export function secondaryFor(colour: Rgb): Rgb {
  const hex = rgbToHex(colour);
  const preset = ACCENT_CHOICES.find((c) => c.hex === hex);
  if (preset) return parseHex(preset.secondary)!;
  const [r, g, b] = [colour[0] / 255, colour[1] / 255, colour[2] / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max - min < 0.08) {
    // Monochrome / silver cover: pair with sleek brushed platinum-slate.
    return [138, 150, 168];
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  // Shift +52° around the colour wheel so cyan pairs with violet, magenta with vivid orange, emerald with aqua, etc.
  return hslToRgb((h + 52) % 360, Math.min(0.92, Math.max(0.62, s)), Math.min(0.66, Math.max(0.52, l)));
}

/** Complementary secondary hex for any hex string (uses curated pair when known, or computes one). */
export function secondaryHexFor(hex: string): string {
  const lower = hex.toLowerCase();
  const preset = ACCENT_CHOICES.find((c) => c.hex === lower);
  if (preset) return preset.secondary;
  const parsed = parseHex(hex);
  return parsed ? rgbToHex(secondaryFor(parsed)) : DEFAULT_SECONDARY;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.7152 * 0 + 0.0722 * channel(b);
}

/** Text on an accent-coloured button: crisp obsidian-black or crisp near-white, whichever reads better. */
export function inkFor(colour: Rgb): string {
  const l = luminance(colour);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? "#06070b" : "#f4f7fb";
}

/** How well `colour` reads on the apps' near-black obsidian background (the WCAG contrast ratio). */
export function contrastOnDark(colour: Rgb): number {
  return (luminance(colour) + 0.05) / (luminance([6, 7, 11]) + 0.05);
}

/** A dual-tone visualizer palette made from one chosen colour and its complementary secondary. */
export function paletteFromHex(hex: string): Palette {
  const pair = ACCENT_CHOICES.find((c) => c.hex === hex.toLowerCase());
  const mid = parseHex(pair?.hex ?? hex) ?? parseHex(DEFAULT_ACCENT)!;
  const alt = parseHex(pair?.secondary ?? secondaryHexFor(hex)) ?? secondaryFor(mid);
  const mix = (to: number, t: number): Rgb => [mid[0] + (to - mid[0]) * t, mid[1] + (to - mid[1]) * t, mid[2] + (to - mid[2]) * t];
  return { hi: mix(255, 0.55), mid, lo: mix(0, 0.45), alt };
}

/** Sets --accent, --accent-2, --accent-grad, --accent-ink, --accent-soft and --accent-line on `root`. */
export function applyAccent(root: HTMLElement, hex: string): void {
  const pair = accentPair(hex);
  const colour = parseHex(pair.hex) ?? parseHex(DEFAULT_ACCENT)!;
  const second = parseHex(pair.secondary) ?? parseHex(DEFAULT_SECONDARY)!;
  root.style.setProperty("--accent", pair.hex);
  root.style.setProperty("--accent-2", pair.secondary);
  root.style.setProperty("--accent-grad", `linear-gradient(135deg, ${pair.hex} 0%, ${pair.secondary} 100%)`);
  root.style.setProperty("--accent-ink", inkFor(colour));
  root.style.setProperty("--accent-soft", `rgba(${colour.join(", ")}, 0.16)`);
  root.style.setProperty("--accent-line", `rgba(${colour.join(", ")}, 0.58)`);
  root.style.setProperty("--accent-2-soft", `rgba(${second.join(", ")}, 0.16)`);
}

/** The choice kept on this device under `key` (default when none or unreadable). */
export function loadAccent(key: string): string {
  try {
    return accentChoice(localStorage.getItem(key));
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function saveAccent(key: string, hex: string): void {
  try {
    localStorage.setItem(key, hex);
  } catch {
    // kept until the app closes
  }
}
