// The TV visualizer's looks (D43/D232): dual-tone palettes taken from the playing album's cover (or the chosen
// theme), rendered across four non-bar styles (Prism Ribbons, Zune Aurora, Harmonic Halo, Metro Horizon) that take
// turns so the picture keeps moving smoothly on OLED screens without boxy equalizer bars. Drawing only; the band
// levels come from tv/spectrum.ts through main.ts.

export type Rgb = [number, number, number];
export type Palette = { hi: Rgb; mid: Rgb; lo: Rgb; alt?: Rgb };

/** Zune Pulse magenta-to-tangerine default, for covers with no readable colour or none at all. */
export const DEFAULT_PALETTE: Palette = {
  hi: [255, 166, 214],
  mid: [255, 30, 142],
  lo: [122, 10, 68],
  alt: [255, 122, 0],
};

export const STYLES = ["ribbons", "aurora", "halo", "horizon"] as const;
export type Style = (typeof STYLES)[number];

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** Silver & brushed platinum shades for black-and-white and grey covers. */
export const NEUTRAL_PALETTE: Palette = {
  hi: [240, 244, 250],
  mid: [192, 200, 214],
  lo: [88, 96, 112],
  alt: [138, 150, 168],
};

/**
 * The cover's most striking colour family (RGBA pixels, e.g. a 32 x 32 copy of the cover), as light, middle,
 * dark and complementary secondary shades that read well on OLED black. Pixels are grouped by hue and weighted
 * by saturation^4 so a vivid accent beats a large muted area. Muted browns/tans count for less; B&W covers give
 * brushed silver.
 */
export function paletteFromPixels(pixels: ArrayLike<number>): Palette {
  const buckets = Array.from({ length: 12 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
  let seen = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    seen += 1;
    const [h, s, l] = rgbToHsl([pixels[i], pixels[i + 1], pixels[i + 2]]);
    if (s < 0.18 || l < 0.1 || l > 0.94) continue;
    let weight = s ** 4 * (1 - Math.abs(l - 0.5) * 1.4);
    if (h >= 10 && h <= 50 && s < 0.5) weight *= 0.35; // muted browns and tans
    const bucket = buckets[Math.floor(h / 30) % 12];
    bucket.weight += weight;
    bucket.x += Math.cos((h * Math.PI) / 180) * weight;
    bucket.y += Math.sin((h * Math.PI) / 180) * weight;
    bucket.s += s * weight;
  }
  if (!seen) return DEFAULT_PALETTE;
  const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight <= 0 || best.weight < seen * 0.001) return NEUTRAL_PALETTE;
  const hue = ((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360;
  const saturation = Math.min(0.9, Math.max(0.55, best.s / best.weight));
  return {
    hi: hslToRgb(hue, saturation * 0.85, 0.82),
    mid: hslToRgb(hue, saturation, 0.58),
    lo: hslToRgb(hue, saturation, 0.3),
    alt: hslToRgb((hue + 52) % 360, Math.min(0.92, Math.max(0.6, saturation)), 0.58),
  };
}

function altOf(p: Palette): Rgb {
  return p.alt ?? p.hi;
}

/** A step of `t` (0..1) from one palette towards another, for slow colour changes between songs. */
export function mixPalette(from: Palette, to: Palette, t: number): Palette {
  const mix = (a: Rgb, b: Rgb): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  return {
    hi: mix(from.hi, to.hi),
    mid: mix(from.mid, to.mid),
    lo: mix(from.lo, to.lo),
    alt: mix(altOf(from), altOf(to)),
  };
}

export const css = ([r, g, b]: Rgb, alpha = 1): string => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Cached gradients and CSS strings per palette & canvas size so Samsung TVs avoid per-frame GC churn. */
type Kit = {
  palette: Palette;
  width: number;
  height: number;
  ribbonFills: CanvasGradient[];
  ribbonEdges: string[];
  auroraGradients: CanvasGradient[];
  auroraStrokes: string[];
  haloFills: string[];
  haloStrokes: string[];
  horizonStrokes: string[];
};
let kit: Kit | null = null;
// Reusable scratch arrays avoid per-frame Float32Array allocations and GC pauses on TV WebKit/WebView.
let ribbonXs = new Float32Array(27);
let ribbonYs = new Float32Array(27);
const haloPx = new Float32Array(48);
const haloPy = new Float32Array(48);

function kitFor(pen: CanvasRenderingContext2D, palette: Palette): Kit {
  const { width, height } = pen.canvas;
  if (kit && kit.palette === palette && kit.width === width && kit.height === height) return kit;
  const c1 = palette.mid;
  const c2 = altOf(palette);
  const white: Rgb = [255, 255, 255];

  const ribbonFills: CanvasGradient[] = [];
  const ribbonEdges: string[] = [];
  const auroraGradients: CanvasGradient[] = [];
  const auroraStrokes: string[] = [];
  for (let l = 0; l < 5; l++) {
    const frac = l / 4;
    const col = mixRgb(c1, c2, frac);
    const baseY = height * (0.58 + frac * 0.22);
    const amp = height * (0.3 - frac * 0.035);
    const grad = pen.createLinearGradient(0, Math.max(0, baseY - amp), 0, height);
    grad.addColorStop(0, css(col, 0.36 - frac * 0.03));
    grad.addColorStop(0.65, css(col, 0.09));
    grad.addColorStop(1, css(col, 0));
    ribbonFills.push(grad);
    ribbonEdges.push(css(mixRgb(col, white, 0.35), 0.8 - frac * 0.08));
    // Unit-radius radial gradient scaled per loop: eliminates 5 GPU gradient allocations every frame.
    const aGrad = pen.createRadialGradient(0, 0, 0.2, 0, 0, 1);
    aGrad.addColorStop(0, css(col, 0.03));
    aGrad.addColorStop(0.75, css(col, 0.34));
    aGrad.addColorStop(1, css(col, 0));
    auroraGradients.push(aGrad);
    auroraStrokes.push(css(mixRgb(col, white, 0.38), 0.54));
  }

  const haloFills: string[] = [];
  const haloStrokes: string[] = [];
  for (let r = 0; r < 3; r++) {
    const col = mixRgb(c1, c2, r / 2);
    haloFills.push(css(col, 0.1));
    haloStrokes.push(css(mixRgb(col, white, 0.3), 0.8 - r * 0.14));
  }

  const horizonStrokes: string[] = [];
  for (let l = 0; l < 7; l++) {
    const frac = l / 6;
    const col = mixRgb(c1, c2, frac);
    horizonStrokes.push(css(col, 0.86 - frac * 0.34));
  }

  kit = { palette, width, height, ribbonFills, ribbonEdges, auroraGradients, auroraStrokes, haloFills, haloStrokes, horizonStrokes };
  return kit;
}

/** Frame pacing: at most ~30 fps on TV/phone, ~20 fps while TV controls are faded. */
export const VIS_FRAME_MS = 32;
export const VIS_IDLE_FRAME_MS = 48;

export const bassBands = (bands: number): number => Math.max(1, Math.round(bands * 0.2));
export const bodyEnd = (bands: number): number => Math.max(2, Math.round(bands * 0.62));

/** Draws one frame. `levels` and `peaks` are 0..1 per band (low to high); `time` in seconds drives gentle motion. */
export function drawStyle(pen: CanvasRenderingContext2D, style: Style, levels: Float32Array, peaks: Float32Array, palette: Palette, time: number): void {
  void peaks;
  const { width, height } = pen.canvas;
  const parts = kitFor(pen, palette);
  pen.clearRect(0, 0, width, height);
  const bands = levels.length;
  if (!bands) return;

  if (style === "ribbons") {
    // Prism Ribbons: 5 layered translucent wave ribbons with luminous leading edges.
    const steps = Math.min(26, Math.max(12, bands));
    if (ribbonXs.length < steps + 1) {
      ribbonXs = new Float32Array(steps + 1);
      ribbonYs = new Float32Array(steps + 1);
    }
    const xs = ribbonXs;
    const ys = ribbonYs;
    for (let l = 0; l < 5; l++) {
      const frac = l / 4;
      const baseY = height * (0.58 + frac * 0.22);
      const amp = height * (0.3 - frac * 0.035);
      const speed = 0.55 + l * 0.22;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const bIdx = Math.min(bands - 1, Math.floor(u * bands));
        const energy = levels[bIdx];
        const wave = Math.sin(u * Math.PI * (2.2 + l * 0.45) + time * speed + l * 1.4) * 0.5 + 0.5;
        const envelope = Math.sin(u * Math.PI);
        xs[i] = u * width;
        ys[i] = baseY - (energy * 0.72 + wave * 0.28) * amp * (0.35 + 0.65 * envelope);
      }
      pen.beginPath();
      pen.moveTo(0, height);
      pen.lineTo(xs[0], ys[0]);
      for (let i = 1; i <= steps; i++) {
        pen.quadraticCurveTo(xs[i - 1], ys[i - 1], (xs[i - 1] + xs[i]) * 0.5, (ys[i - 1] + ys[i]) * 0.5);
      }
      pen.lineTo(width, ys[steps]);
      pen.lineTo(width, height);
      pen.closePath();
      pen.fillStyle = parts.ribbonFills[l];
      pen.fill();

      pen.beginPath();
      pen.moveTo(xs[0], ys[0]);
      for (let i = 1; i <= steps; i++) {
        pen.quadraticCurveTo(xs[i - 1], ys[i - 1], (xs[i - 1] + xs[i]) * 0.5, (ys[i - 1] + ys[i]) * 0.5);
      }
      pen.lineTo(width, ys[steps]);
      pen.strokeStyle = parts.ribbonEdges[l];
      pen.lineWidth = Math.max(2, height * 0.006);
      pen.stroke();
    }
  } else if (style === "aurora") {
    // Zune Aurora: orbiting translucent light-field silk loops breathing with bass and mids.
    let bass = 0;
    let mid = 0;
    const low = bassBands(bands);
    const midEnd = bodyEnd(bands);
    for (let b = 0; b < low; b++) bass += levels[b] / low;
    for (let b = low; b < midEnd; b++) mid += levels[b] / Math.max(1, midEnd - low);
    const cx = width * 0.5;
    const cy = height * 0.5;
    pen.save();
    pen.globalCompositeOperation = "lighter";
    for (let l = 0; l < 5; l++) {
      const frac = l / 4;
      const rx = width * (0.24 + frac * 0.09 + bass * 0.07);
      const ry = height * (0.22 + (1 - frac) * 0.1 + mid * 0.08);
      const angle = time * (0.18 + l * 0.06) * (l % 2 === 0 ? 1 : -1) + l * 0.7;
      pen.save();
      pen.translate(cx + Math.cos(time * 0.4 + l) * width * 0.05, cy + Math.sin(time * 0.35 + l) * height * 0.04);
      pen.rotate(angle);
      pen.save();
      pen.scale(rx, ry);
      pen.globalAlpha = Math.min(1, 0.65 + bass * 0.45);
      pen.beginPath();
      pen.arc(0, 0, 1, 0, Math.PI * 2);
      pen.fillStyle = parts.auroraGradients[l];
      pen.fill();
      pen.restore();
      pen.globalAlpha = 1;
      pen.beginPath();
      pen.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      pen.strokeStyle = parts.auroraStrokes[l];
      pen.lineWidth = Math.max(2, height * 0.005);
      pen.stroke();
      pen.restore();
    }
    pen.restore();
  } else if (style === "halo") {
    // Harmonic Halo: 3 nested smooth closed organic waveform rings rotating gently in opposite directions.
    const cx = width * 0.5;
    const cy = height * 0.5;
    const baseR = Math.min(width, height) * 0.24;
    const pts = 48;
    const px = haloPx;
    const py = haloPy;
    pen.save();
    pen.globalCompositeOperation = "lighter";
    for (let r = 0; r < 3; r++) {
      const spin = time * (r % 2 === 0 ? 0.22 : -0.17) + r * 1.2;
      for (let i = 0; i < pts; i++) {
        const u = i / pts;
        const mirrorBand = i < pts / 2 ? Math.floor((i / (pts / 2)) * bands) : Math.floor(((pts - 1 - i) / (pts / 2)) * bands);
        const lvl = levels[Math.min(bands - 1, mirrorBand)];
        const angle = spin + u * Math.PI * 2;
        const radius = baseR * (0.78 + r * 0.24) + lvl * baseR * (0.48 - r * 0.08) + Math.sin(angle * 3 + time * 2 + r) * 6;
        px[i] = cx + Math.cos(angle) * radius;
        py[i] = cy + Math.sin(angle) * radius;
      }
      pen.beginPath();
      pen.moveTo((px[pts - 1] + px[0]) * 0.5, (py[pts - 1] + py[0]) * 0.5);
      for (let i = 0; i < pts; i++) {
        const next = (i + 1) % pts;
        pen.quadraticCurveTo(px[i], py[i], (px[i] + px[next]) * 0.5, (py[i] + py[next]) * 0.5);
      }
      pen.closePath();
      pen.fillStyle = parts.haloFills[r];
      pen.fill();
      pen.strokeStyle = parts.haloStrokes[r];
      pen.lineWidth = Math.max(2.2, height * 0.0065);
      pen.stroke();
    }
    pen.restore();
  } else {
    // Metro Horizon: architectural Zune/Windows 8 light contours rising cleanly behind lyrics.
    const steps = 36;
    for (let l = 0; l < 7; l++) {
      const frac = l / 6;
      const yBase = height * (0.42 + frac * 0.46);
      pen.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * width;
        const distCenter = Math.abs(u - 0.5) * 2;
        const band = Math.min(bands - 1, Math.floor(distCenter * (bands - 1)));
        const lift = levels[band] * height * (0.16 * (1 - frac * 0.45)) * Math.cos(distCenter * Math.PI * 0.5);
        const ripple = Math.sin(u * 10 + time * (1.2 + frac) + l) * (4 + levels[band] * 8);
        const y = yBase - lift + ripple;
        if (i === 0) pen.moveTo(x, y);
        else pen.lineTo(x, y);
      }
      pen.strokeStyle = parts.horizonStrokes[l];
      pen.lineWidth = Math.max(1.8, (1.4 - frac * 0.6) * height * 0.006);
      pen.stroke();
    }
  }
  pen.globalAlpha = 1;
}
