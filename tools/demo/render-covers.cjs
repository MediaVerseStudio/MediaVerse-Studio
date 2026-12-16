/*
 * Draws the demo library's 32 era-authentic album covers (1982–2025 across Punk, Pop, Rock, Alternative, Metal,
 * and Hip-Hop) from tools/demo/demo-library.json. Runs in the app's own Electron (canvas), no external tools.
 *
 *   electron tools/demo/render-covers.cjs <library-folder>
 *
 * Writes <folder>/<artist>/<album>/cover.jpg (1000 px) and cover-embed.jpg (500 px, for LAME embedding).
 */
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const plan = JSON.parse(fs.readFileSync(path.join(__dirname, "demo-library.json"), "utf8"));
const folder = path.resolve(process.argv[process.argv.length - 1]);
const safe = (name) => name.replace(/[\\/:*?"<>|]/g, "_").replace(/\.+$/, "");

const pageCode = String.raw`
function rng(seed) {
  let s = 2166136261 >>> 0;
  for (const c of seed) { s ^= c.charCodeAt(0); s = Math.imul(s, 16777619) >>> 0; }
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
}
function addGrain(g, S, r, amount = 22) {
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] = Math.min(255, Math.max(0, d[i] + n));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);
}
function addSleeveWear(g, S, r, alpha = 0.08) {
  // Subtle circular vinyl record ring-wear impression on vintage 80s/90s sleeves
  g.save();
  g.strokeStyle = "rgba(255,255,255," + alpha + ")";
  g.lineWidth = S * 0.018;
  g.filter = "blur(" + (S * 0.014) + "px)";
  g.beginPath();
  g.arc(S * 0.5, S * 0.5, S * 0.46, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
function fitText(g, text, maxW, startPx, fontFn) {
  let px = startPx;
  g.font = fontFn(px);
  while (g.measureText(text).width > maxW && px > startPx * 0.35) {
    px *= 0.92;
    g.font = fontFn(px);
  }
  return px;
}

const sleeves = {
  // 1982 Rock/Synth: 80s chrome highway sunset + perspective laser horizon + italic chrome type
  chrome80s(g, S, [bg, a1, a2], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S * 0.56);
    sky.addColorStop(0, bg); sky.addColorStop(0.65, "#240a3d"); sky.addColorStop(1, a1);
    g.fillStyle = sky; g.fillRect(0, 0, S, S * 0.56);
    for (let i = 0; i < 90; i++) { g.fillStyle = "rgba(255,255,255," + (r() * 0.85) + ")"; g.fillRect(r() * S, r() * S * 0.45, S * 0.003, S * 0.003); }
    const sun = g.createLinearGradient(0, S * 0.14, 0, S * 0.56);
    sun.addColorStop(0, "#fff0a6"); sun.addColorStop(0.45, a1); sun.addColorStop(1, "#7c1158");
    g.fillStyle = sun; g.beginPath(); g.arc(S * 0.5, S * 0.46, S * 0.22, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 6; i++) { g.fillStyle = bg; g.fillRect(S * 0.22, S * (0.43 + i * 0.024), S * 0.56, S * (0.005 + i * 0.002)); }
    g.fillStyle = bg; g.fillRect(0, S * 0.56, S, S * 0.44);
    g.strokeStyle = a2; g.lineWidth = S * 0.0035;
    for (let i = 0; i <= 10; i++) { const y = S * 0.56 + Math.pow(i / 10, 2.1) * S * 0.44; g.globalAlpha = 0.25 + i * 0.07; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let i = -9; i <= 9; i++) { g.globalAlpha = 0.55; g.beginPath(); g.moveTo(S * 0.5 + i * S * 0.025, S * 0.56); g.lineTo(S * 0.5 + i * S * 0.18, S); g.stroke(); }
    g.globalAlpha = 1;
    // Bold 80s chrome band title at top
    g.textAlign = "center";
    const px = fitText(g, al.artist.toUpperCase(), S * 0.86, S * 0.11, (p) => "italic 900 " + p + "px 'Arial Black', Impact, sans-serif");
    const chrome = g.createLinearGradient(0, S * 0.12, 0, S * 0.24);
    chrome.addColorStop(0, "#ffffff"); chrome.addColorStop(0.48, a2); chrome.addColorStop(0.52, "#1c1038"); chrome.addColorStop(1, a1);
    g.fillStyle = chrome; g.strokeStyle = "#ffffff"; g.lineWidth = S * 0.005;
    g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.21); g.strokeText(al.artist.toUpperCase(), S * 0.5, S * 0.21);
    g.fillStyle = "#ffffff"; g.font = "700 " + (S * 0.042) + "px 'Segoe UI', sans-serif";
    g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.91);
    addSleeveWear(g, S, r, 0.07); addGrain(g, S, r, 18);
  },

  // 1983 Hardcore Punk: stark xerox halftone, diagonal red spray slash, taped ransom stencil blocks
  punkZine(g, S, [bg, red, paper], r, al) {
    g.fillStyle = paper; g.fillRect(0, 0, S, S);
    // Xeroxed halftone diagonal shadow half
    g.fillStyle = bg; g.beginPath(); g.moveTo(0, 0); g.lineTo(S * 0.72, 0); g.lineTo(S * 0.34, S); g.lineTo(0, S); g.closePath(); g.fill();
    // Distressed xerox halftone dots
    for (let y = 0; y < S; y += S * 0.022) for (let x = 0; x < S; x += S * 0.022) {
      if (r() > 0.62) { g.fillStyle = x < S * 0.55 ? hexA(paper, 0.16) : hexA(bg, 0.18); g.beginPath(); g.arc(x, y, S * (0.004 + r() * 0.005), 0, Math.PI * 2); g.fill(); }
    }
    // Bold crimson punk diagonal stripe
    g.save(); g.translate(S * 0.5, S * 0.5); g.rotate(-0.22);
    g.fillStyle = red; g.fillRect(-S * 0.7, -S * 0.12, S * 1.4, S * 0.24);
    g.fillStyle = bg; g.fillRect(-S * 0.42, -S * 0.085, S * 0.84, S * 0.17);
    g.textAlign = "center"; g.textBaseline = "middle";
    fitText(g, al.album.toUpperCase(), S * 0.76, S * 0.12, (p) => "900 " + p + "px Impact, 'Arial Black', sans-serif");
    g.fillStyle = paper; g.fillText(al.album.toUpperCase(), 0, 0);
    g.restore();
    // Stamped band tape strip at top-left
    g.save(); g.translate(S * 0.07, S * 0.11); g.rotate(0.05);
    g.fillStyle = paper; g.fillRect(0, 0, S * 0.52, S * 0.1);
    g.fillStyle = bg; g.font = "900 " + (S * 0.056) + "px 'Courier New', monospace"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText(al.artist.toUpperCase(), S * 0.025, S * 0.052);
    g.restore();
    addGrain(g, S, r, 38); addSleeveWear(g, S, r, 0.11);
  },

  // 1984 Heavy Metal: dark electric storm + sharp metallic shards + blazing electric lightning
  metalChrome(g, S, [bg, blue, silver], r, al) {
    const grd = g.createRadialGradient(S * 0.5, S * 0.42, S * 0.02, S * 0.5, S * 0.48, S * 0.65);
    grd.addColorStop(0, "#1d4ed8"); grd.addColorStop(0.5, bg); grd.addColorStop(1, "#02040a");
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    // Sharp angular metallic horizon mountain ridge
    g.fillStyle = "#040710"; g.beginPath(); g.moveTo(0, S); g.lineTo(0, S * 0.68); g.lineTo(S * 0.2, S * 0.52); g.lineTo(S * 0.42, S * 0.64); g.lineTo(S * 0.56, S * 0.44); g.lineTo(S * 0.78, S * 0.62); g.lineTo(S, S * 0.5); g.lineTo(S, S); g.closePath(); g.fill();
    // Electric lightning bolt
    g.strokeStyle = "#ffffff"; g.shadowColor = blue; g.shadowBlur = S * 0.03; g.lineWidth = S * 0.011;
    g.beginPath(); g.moveTo(S * 0.52, 0); g.lineTo(S * 0.46, S * 0.22); g.lineTo(S * 0.55, S * 0.26); g.lineTo(S * 0.49, S * 0.52); g.stroke();
    g.lineWidth = S * 0.004; g.beginPath(); g.moveTo(S * 0.55, S * 0.26); g.lineTo(S * 0.66, S * 0.39); g.stroke();
    g.shadowBlur = 0;
    // Metallic embossed emblem border
    g.strokeStyle = silver; g.lineWidth = S * 0.008; g.strokeRect(S * 0.06, S * 0.06, S * 0.88, S * 0.88);
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.8, S * 0.105, (p) => "900 " + p + "px Impact, sans-serif");
    const met = g.createLinearGradient(0, S * 0.71, 0, S * 0.83);
    met.addColorStop(0, "#ffffff"); met.addColorStop(0.5, silver); met.addColorStop(0.52, "#475569"); met.addColorStop(1, blue);
    g.fillStyle = met; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.81);
    g.fillStyle = silver; g.font = "700 " + (S * 0.038) + "px 'Segoe UI', sans-serif";
    g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.88);
    addGrain(g, S, r, 16);
  },

  // 1985 Synth-Pop: colorful Memphis geometric shapes, hot pink & electric aqua
  memphis80s(g, S, [bg, pink, aqua], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    // Bold overlapping geometric circle, triangle, zigzags
    g.fillStyle = pink; g.beginPath(); g.arc(S * 0.34, S * 0.4, S * 0.24, 0, Math.PI * 2); g.fill();
    g.fillStyle = aqua; g.beginPath(); g.moveTo(S * 0.5, S * 0.2); g.lineTo(S * 0.86, S * 0.72); g.lineTo(S * 0.34, S * 0.68); g.closePath(); g.fill();
    g.fillStyle = "#fde047"; g.beginPath(); g.arc(S * 0.72, S * 0.26, S * 0.09, 0, Math.PI * 2); g.fill();
    // Striped shadow overlay
    g.strokeStyle = bg; g.lineWidth = S * 0.012;
    for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(S * 0.14, S * (0.28 + i * 0.035)); g.lineTo(S * 0.54, S * (0.28 + i * 0.035)); g.stroke(); }
    // Squiggle line
    g.strokeStyle = "#ffffff"; g.lineWidth = S * 0.012; g.lineCap = "round"; g.beginPath();
    for (let i = 0; i < 10; i++) g.lineTo(S * (0.12 + i * 0.085), S * (0.76 + (i % 2 ? -0.025 : 0.025)));
    g.stroke();
    g.textAlign = "left";
    g.fillStyle = "#ffffff"; g.font = "800 " + (S * 0.042) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.14);
    fitText(g, al.album, S * 0.84, S * 0.095, (p) => "italic 800 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album, S * 0.08, S * 0.91);
    addGrain(g, S, r, 14);
  },

  // 1986 Arena/Heartland Rock: moody wet highway headlight streaks in deep cobalt & amber
  noirHighway(g, S, [bg, amber, light], r, al) {
    const grd = g.createLinearGradient(0, 0, 0, S);
    grd.addColorStop(0, "#050914"); grd.addColorStop(0.58, bg); grd.addColorStop(1, "#04060d");
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    g.save(); g.filter = "blur(" + (S * 0.028) + "px)";
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 3 === 0 ? hexA(amber, 0.72) : i % 3 === 1 ? hexA("#ef4444", 0.55) : hexA("#38bdf8", 0.4);
      g.beginPath(); g.arc(S * (0.12 + r() * 0.76), S * (0.36 + r() * 0.26), S * (0.025 + r() * 0.06), 0, Math.PI * 2); g.fill();
    }
    g.restore();
    // Wet asphalt horizontal reflections
    for (let i = 0; i < 34; i++) {
      g.fillStyle = hexA(i % 2 ? amber : light, 0.08 + r() * 0.16);
      g.fillRect(S * (0.08 + r() * 0.65), S * (0.62 + r() * 0.34), S * (0.08 + r() * 0.24), S * 0.004);
    }
    // Crisp white editorial framing rule
    g.strokeStyle = hexA(light, 0.4); g.lineWidth = S * 0.003; g.strokeRect(S * 0.07, S * 0.07, S * 0.86, S * 0.86);
    g.textAlign = "left";
    g.fillStyle = amber; g.font = "700 " + (S * 0.036) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.11, S * 0.17);
    fitText(g, al.album, S * 0.78, S * 0.082, (p) => "600 " + p + "px Georgia, serif");
    g.fillStyle = light; g.fillText(al.album, S * 0.11, S * 0.26);
    addGrain(g, S, r, 24);
  },

  // 1987 Old-School Hip-Hop: bold red-gold-black geometric blocks + turntable rings + varsity headline
  oldSchoolRap(g, S, [bg, gold, red], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.fillStyle = red; g.fillRect(0, S * 0.14, S, S * 0.24);
    g.fillStyle = gold; g.fillRect(0, S * 0.38, S, S * 0.035);
    g.fillStyle = gold; g.fillRect(0, S * 0.105, S, S * 0.035);
    // Bold graphic turntable rings on right
    g.strokeStyle = gold; g.lineWidth = S * 0.016;
    g.beginPath(); g.arc(S * 0.68, S * 0.66, S * 0.24, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = red; g.lineWidth = S * 0.01;
    g.beginPath(); g.arc(S * 0.68, S * 0.66, S * 0.16, 0, Math.PI * 2); g.stroke();
    g.fillStyle = gold; g.beginPath(); g.arc(S * 0.68, S * 0.66, S * 0.06, 0, Math.PI * 2); g.fill();
    g.textAlign = "left";
    fitText(g, al.artist.toUpperCase(), S * 0.86, S * 0.095, (p) => "900 " + p + "px Impact, 'Arial Black', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.artist.toUpperCase(), S * 0.07, S * 0.31);
    fitText(g, al.album.toUpperCase(), S * 0.52, S * 0.078, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = gold; g.fillText(al.album.toUpperCase(), S * 0.07, S * 0.82);
    g.fillStyle = "#ffffff"; g.font = "700 " + (S * 0.03) + "px 'Courier New', monospace";
    g.fillText("STEREO 1987 · SIDE A", S * 0.07, S * 0.89);
    addGrain(g, S, r, 22); addSleeveWear(g, S, r, 0.09);
  },

  // 1988 Skate Punk: bold acid-lime & hot-pink diagonal racing stripes + checkered skate strip
  skateDeck(g, S, [bg, lime, pink], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.save(); g.translate(S * 0.5, S * 0.5); g.rotate(-0.42);
    g.fillStyle = lime; g.fillRect(-S, -S * 0.24, S * 2, S * 0.14);
    g.fillStyle = pink; g.fillRect(-S, -S * 0.06, S * 2, S * 0.1);
    // Checkerboard strip
    const sq = S * 0.045;
    for (let x = -S; x < S; x += sq) {
      g.fillStyle = (Math.floor((x + S) / sq) % 2 === 0) ? "#ffffff" : bg;
      g.fillRect(x, S * 0.08, sq, sq);
      g.fillStyle = (Math.floor((x + S) / sq) % 2 === 1) ? "#ffffff" : bg;
      g.fillRect(x, S * 0.08 + sq, sq, sq);
    }
    g.restore();
    g.textAlign = "left";
    g.fillStyle = lime; g.font = "900 " + (S * 0.05) + "px Impact, sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.07, S * 0.14);
    fitText(g, al.album.toUpperCase(), S * 0.86, S * 0.12, (p) => "900 " + p + "px Impact, 'Arial Black', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album.toUpperCase(), S * 0.07, S * 0.9);
    addGrain(g, S, r, 24);
  },

  // 1989 Thrash Metal: jagged crimson & silver fracture shards bursting from dark void
  thrashShards(g, S, [bg, red, silver], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + r() * 0.2;
      g.fillStyle = i % 3 === 0 ? red : i % 3 === 1 ? "#1f2430" : hexA(silver, 0.24);
      g.beginPath();
      g.moveTo(S * 0.5, S * 0.48);
      g.lineTo(S * 0.5 + Math.cos(a) * S * 0.65, S * 0.48 + Math.sin(a) * S * 0.65);
      g.lineTo(S * 0.5 + Math.cos(a + 0.16) * S * 0.35, S * 0.48 + Math.sin(a + 0.16) * S * 0.35);
      g.closePath(); g.fill();
    }
    g.fillStyle = bg; g.beginPath(); g.arc(S * 0.5, S * 0.48, S * 0.14, 0, Math.PI * 2); g.fill();
    g.strokeStyle = red; g.lineWidth = S * 0.012; g.stroke();
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.86, S * 0.105, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = silver; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.17);
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.068, (p) => "800 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = red; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.9);
    addGrain(g, S, r, 26);
  },

  // 1992 Seattle Grunge: high-contrast cyan/charcoal duotone photocopy + raw typewriter type
  grungeXerox(g, S, [bg, teal, paper], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    // Moody abstract photographic light-leak bands
    g.save(); g.filter = "blur(" + (S * 0.04) + "px)";
    for (let i = 0; i < 6; i++) {
      g.fillStyle = hexA(i % 2 ? teal : paper, 0.32);
      g.fillRect(S * (0.05 + r() * 0.5), S * (0.1 + r() * 0.6), S * (0.2 + r() * 0.4), S * (0.08 + r() * 0.18));
    }
    g.restore();
    // Distressed photocopy scanlines
    for (let y = 0; y < S; y += S * 0.008) {
      if (r() > 0.72) { g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(0, y, S, S * 0.003); }
    }
    // Lowercase gritty 90s sleeve typography
    g.textAlign = "left";
    g.fillStyle = teal; g.font = "700 " + (S * 0.044) + "px 'Courier New', monospace";
    g.fillText(al.artist.toLowerCase(), S * 0.08, S * 0.76);
    fitText(g, al.album.toLowerCase(), S * 0.84, S * 0.085, (p) => "700 " + p + "px 'Courier New', monospace");
    g.fillStyle = paper; g.fillText(al.album.toLowerCase(), S * 0.08, S * 0.86);
    addGrain(g, S, r, 44);
  },

  // 1994 Golden-Era East Coast Hip-Hop: high-contrast B&W grainy skyline silhouette + classic serif + yellow accent bar
  boomBap90s(g, S, [bg, gold, white], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, "#262a33"); sky.addColorStop(0.55, "#111318"); sky.addColorStop(1, "#050608");
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    // City skyline silhouette + glowing apartment windows
    let x = 0;
    while (x < S) {
      const bw = S * (0.055 + r() * 0.09);
      const bh = S * (0.22 + r() * 0.44);
      g.fillStyle = "#08090c"; g.fillRect(x, S - bh, bw - S * 0.004, bh);
      for (let wy = S - bh + S * 0.03; wy < S - S * 0.16; wy += S * 0.03) {
        for (let wx = x + S * 0.012; wx < x + bw - S * 0.02; wx += S * 0.022) {
          if (r() > 0.68) { g.fillStyle = r() > 0.8 ? hexA(gold, 0.8) : "rgba(255,255,255,0.45)"; g.fillRect(wx, wy, S * 0.01, S * 0.014); }
        }
      }
      x += bw;
    }
    // Iconic 90s editorial top headline + gold divider
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.84, S * 0.056, (p) => "700 " + p + "px Georgia, serif");
    g.fillStyle = white; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.14);
    g.fillStyle = gold; g.fillRect(S * 0.36, S * 0.165, S * 0.28, S * 0.008);
    fitText(g, al.album.toUpperCase(), S * 0.86, S * 0.095, (p) => "700 " + p + "px Georgia, serif");
    g.fillStyle = white; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.27);
    // Clean bottom-right monochrome studio seal
    g.fillStyle = white; g.fillRect(S * 0.72, S * 0.86, S * 0.22, S * 0.08);
    g.fillStyle = bg; g.fillRect(S * 0.728, S * 0.868, S * 0.204, S * 0.064);
    g.fillStyle = white; g.font = "900 " + (S * 0.022) + "px 'Arial Black', sans-serif";
    g.fillText("HI-FI MASTER", S * 0.83, S * 0.908);
    addGrain(g, S, r, 34);
  },

  // 1995 Alternative Rock: moody overcast architectural grid + bold orange square + clean lowercase Helvetica
  altGrid90s(g, S, [bg, accent, light], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.strokeStyle = hexA(light, 0.12); g.lineWidth = S * 0.003;
    for (let i = 1; i < 6; i++) {
      g.beginPath(); g.moveTo(i * S / 6, 0); g.lineTo(i * S / 6, S); g.stroke();
      g.beginPath(); g.moveTo(0, i * S / 6); g.lineTo(S, i * S / 6); g.stroke();
    }
    g.fillStyle = accent; g.fillRect(S / 6, S / 6, S / 3, S / 3);
    g.fillStyle = hexA(light, 0.85); g.fillRect(S / 2, S / 3, S / 6, S / 6);
    g.textAlign = "left";
    g.fillStyle = light; g.font = "300 " + (S * 0.044) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toLowerCase(), S / 6, S * 0.74);
    fitText(g, al.album.toLowerCase(), S * 0.66, S * 0.095, (p) => "700 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = light; g.fillText(al.album.toLowerCase(), S / 6, S * 0.84);
    addGrain(g, S, r, 18);
  },

  // 1996 Industrial Metal: heavy rusted steel slab, stamped bolts & stark orange industrial stencil
  industrialSlab(g, S, [bg, steel, orange], r, al) {
    const grd = g.createLinearGradient(0, 0, S, S);
    grd.addColorStop(0, "#272b33"); grd.addColorStop(0.5, bg); grd.addColorStop(1, "#090a0d");
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    // Brushed horizontal metal scratches
    for (let i = 0; i < 180; i++) {
      g.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.08)";
      g.fillRect(0, r() * S, S, S * 0.0025);
    }
    // Central heavy monolith block
    g.fillStyle = "#090b0f"; g.fillRect(S * 0.24, S * 0.16, S * 0.52, S * 0.54);
    g.strokeStyle = steel; g.lineWidth = S * 0.008; g.strokeRect(S * 0.24, S * 0.16, S * 0.52, S * 0.54);
    g.fillStyle = orange; g.fillRect(S * 0.24, S * 0.64, S * 0.52, S * 0.06);
    // Corner rivets
    for (const [rx, ry] of [[0.1,0.1],[0.9,0.1],[0.1,0.9],[0.9,0.9]]) {
      g.fillStyle = steel; g.beginPath(); g.arc(S * rx, S * ry, S * 0.016, 0, Math.PI * 2); g.fill();
    }
    g.textAlign = "center";
    fitText(g, al.album.toUpperCase(), S * 0.78, S * 0.095, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = "#e2e8f0"; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.84);
    g.fillStyle = orange; g.font = "700 " + (S * 0.034) + "px 'Courier New', monospace";
    g.fillText(al.artist.toUpperCase() + " // 096", S * 0.5, S * 0.91);
    addGrain(g, S, r, 26);
  },

  // 1997 Pop Punk: yellow/black diagonal caution hazard burst + bold red stamp
  hazardPopPunk(g, S, [bg, yellow, red], r, al) {
    g.fillStyle = yellow; g.fillRect(0, 0, S, S);
    g.save(); g.translate(S * 0.5, S * 0.5); g.rotate(-0.65);
    g.fillStyle = bg;
    for (let i = -8; i <= 8; i++) if (i % 2 === 0) g.fillRect(i * S * 0.11, -S, S * 0.055, S * 2);
    g.restore();
    // Bold tilted red badge in center
    g.save(); g.translate(S * 0.5, S * 0.48); g.rotate(-0.07);
    g.fillStyle = bg; g.fillRect(-S * 0.42, -S * 0.2, S * 0.84, S * 0.4);
    g.strokeStyle = red; g.lineWidth = S * 0.022; g.strokeRect(-S * 0.42, -S * 0.2, S * 0.84, S * 0.4);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = yellow; g.font = "900 " + (S * 0.048) + "px Impact, sans-serif";
    g.fillText(al.artist.toUpperCase(), 0, -S * 0.09);
    fitText(g, al.album.toUpperCase(), S * 0.74, S * 0.1, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album.toUpperCase(), 0, S * 0.045);
    g.restore();
    addGrain(g, S, r, 22);
  },

  // 1998 West Coast Hip-Hop: royal purple twilight sky + golden lowrider sun + palm silhouettes
  westCoastGold(g, S, [bg, gold, violet], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, bg); sky.addColorStop(0.55, "#4c1d95"); sky.addColorStop(0.85, gold); sky.addColorStop(1, "#120720");
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    g.fillStyle = gold; g.beginPath(); g.arc(S * 0.5, S * 0.55, S * 0.2, 0, Math.PI * 2); g.fill();
    // Palm silhouettes on left & right
    g.fillStyle = "#090412";
    for (const [bx, lean] of [[0.18, 0.08], [0.84, -0.09]]) {
      g.beginPath(); g.moveTo(S * bx, S); g.quadraticCurveTo(S * (bx + lean), S * 0.65, S * (bx + lean * 1.3), S * 0.34);
      g.lineTo(S * (bx + lean * 1.3 + 0.022), S * 0.34); g.quadraticCurveTo(S * (bx + lean + 0.03), S * 0.65, S * (bx + 0.04), S); g.fill();
      const tx = S * (bx + lean * 1.3), ty = S * 0.34;
      for (let a = 0; a < 7; a++) {
        const ang = (a / 7) * Math.PI * 2;
        g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(tx + Math.cos(ang) * S * 0.12, ty + Math.sin(ang) * S * 0.06 - S * 0.03, tx + Math.cos(ang) * S * 0.17, ty + Math.sin(ang) * S * 0.13);
        g.lineWidth = S * 0.014; g.strokeStyle = "#090412"; g.stroke();
      }
    }
    // Gold pinstripe frame
    g.strokeStyle = gold; g.lineWidth = S * 0.008; g.strokeRect(S * 0.05, S * 0.05, S * 0.9, S * 0.9);
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.8, S * 0.082, (p) => "italic 700 " + p + "px Georgia, serif");
    g.fillStyle = gold; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.17);
    g.fillStyle = "#ffffff"; g.font = "700 " + (S * 0.044) + "px 'Segoe UI', sans-serif";
    g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.9);
    addGrain(g, S, r, 16);
  },

  // 1999 Y2K Pop: glossy radial cyan-to-magenta orb + kinetic star rings + futuristic sans
  y2kPop(g, S, [bg, cyan, pink], r, al) {
    const grd = g.createLinearGradient(0, 0, S, S);
    grd.addColorStop(0, bg); grd.addColorStop(0.55, "#1d1b59"); grd.addColorStop(1, "#3b0a45");
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    g.strokeStyle = hexA(cyan, 0.55); g.lineWidth = S * 0.007;
    for (let i = 1; i <= 5; i++) { g.beginPath(); g.ellipse(S * 0.5, S * 0.44, S * 0.1 * i, S * 0.04 * i, -0.35, 0, Math.PI * 2); g.stroke(); }
    const orb = g.createRadialGradient(S * 0.44, S * 0.36, S * 0.02, S * 0.5, S * 0.44, S * 0.22);
    orb.addColorStop(0, "#ffffff"); orb.addColorStop(0.35, cyan); orb.addColorStop(0.85, pink); orb.addColorStop(1, bg);
    g.fillStyle = orb; g.beginPath(); g.arc(S * 0.5, S * 0.44, S * 0.21, 0, Math.PI * 2); g.fill();
    g.textAlign = "center";
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.095, (p) => "800 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.83);
    g.fillStyle = cyan; g.font = "700 " + (S * 0.036) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.9);
  },

  // 2001 Minimalist Alternative: stark off-white Swiss sleeve + crisp cobalt geometric rings
  swissMinimal(g, S, [bg, blue, ink], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.fillStyle = blue; g.beginPath(); g.arc(S * 0.62, S * 0.44, S * 0.24, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink; g.lineWidth = S * 0.012; g.beginPath(); g.arc(S * 0.44, S * 0.44, S * 0.24, 0, Math.PI * 2); g.stroke();
    g.fillStyle = ink; g.fillRect(S * 0.08, S * 0.74, S * 0.84, S * 0.005);
    g.textAlign = "left";
    g.fillStyle = ink; g.font = "700 " + (S * 0.038) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.82);
    fitText(g, al.album, S * 0.84, S * 0.072, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = blue; g.fillText(al.album, S * 0.08, S * 0.9);
    addGrain(g, S, r, 10);
  },

  // 2003 Nu-Metal / Hard Rock: heavy dark distressed halftone + amber warning stripes + chunky stencil
  grungeHalftone(g, S, [bg, amber, bone], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? hexA(amber, 0.16) : hexA(bone, 0.08);
      g.fillRect(S * (0.04 + r() * 0.4), S * (0.04 + r() * 0.7), S * (0.3 + r() * 0.5), S * (0.02 + r() * 0.07));
    }
    // Giant bold gear/crosshair graphic
    g.strokeStyle = amber; g.lineWidth = S * 0.024;
    g.beginPath(); g.arc(S * 0.5, S * 0.44, S * 0.24, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = bone; g.lineWidth = S * 0.008;
    g.beginPath(); g.moveTo(S * 0.16, S * 0.44); g.lineTo(S * 0.84, S * 0.44); g.moveTo(S * 0.5, S * 0.1); g.lineTo(S * 0.5, S * 0.78); g.stroke();
    g.textAlign = "center";
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.115, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = bone; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.85);
    g.fillStyle = amber; g.font = "800 " + (S * 0.038) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.92);
    addGrain(g, S, r, 36);
  },

  // 2004 Punk Torn Collage: jagged layered torn paper ribbons in crimson, cream & charcoal
  tornCollage(g, S, [bg, red, cream], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    const drawTear = (yBase, h, color) => {
      g.fillStyle = color; g.beginPath(); g.moveTo(0, yBase);
      for (let x = 0; x <= S; x += S / 24) g.lineTo(x, yBase + (r() - 0.5) * S * 0.035);
      for (let x = S; x >= 0; x -= S / 24) g.lineTo(x, yBase + h + (r() - 0.5) * S * 0.035);
      g.closePath(); g.fill();
    };
    drawTear(S * 0.18, S * 0.26, red);
    drawTear(S * 0.48, S * 0.22, cream);
    g.textAlign = "left";
    g.fillStyle = "#ffffff"; g.font = "900 " + (S * 0.056) + "px Impact, sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.34);
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.11, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = bg; g.fillText(al.album.toUpperCase(), S * 0.08, S * 0.63);
    addGrain(g, S, r, 30);
  },

  // 2005 Garage Rock: iconic White-Stripes-style bold red/black/white graphic symmetry
  garageRed(g, S, [red, black, white], r, al) {
    g.fillStyle = red; g.fillRect(0, 0, S, S);
    g.fillStyle = black;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(S * 0.5, S * 0.5); g.lineTo(0, S); g.closePath(); g.fill();
    g.fillStyle = white;
    g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.22, 0, Math.PI * 2); g.fill();
    g.fillStyle = black;
    g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.12, 0, Math.PI * 2); g.fill();
    g.fillStyle = red;
    g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.045, 0, Math.PI * 2); g.fill();
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.86, S * 0.068, (p) => "900 " + p + "px 'Arial Black', sans-serif");
    g.fillStyle = white; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.12);
    fitText(g, al.album.toUpperCase(), S * 0.86, S * 0.06, (p) => "900 " + p + "px 'Arial Black', sans-serif");
    g.fillStyle = white; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.92);
    addGrain(g, S, r, 16);
  },

  // 2006 Underground Hip-Hop: architectural blueprint schematic grid + compass geometry
  blueprintRap(g, S, [bg, cyan, white], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.strokeStyle = hexA(cyan, 0.22); g.lineWidth = S * 0.002;
    for (let i = 0; i <= 16; i++) {
      g.beginPath(); g.moveTo(i * S / 16, 0); g.lineTo(i * S / 16, S); g.stroke();
      g.beginPath(); g.moveTo(0, i * S / 16); g.lineTo(S, i * S / 16); g.stroke();
    }
    g.strokeStyle = white; g.lineWidth = S * 0.006;
    g.strokeRect(S * 0.06, S * 0.06, S * 0.88, S * 0.88);
    g.beginPath(); g.arc(S * 0.5, S * 0.44, S * 0.25, 0, Math.PI * 2); g.stroke();
    g.setLineDash([S * 0.015, S * 0.015]);
    g.beginPath(); g.arc(S * 0.5, S * 0.44, S * 0.17, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.moveTo(S * 0.2, S * 0.44); g.lineTo(S * 0.8, S * 0.44); g.moveTo(S * 0.5, S * 0.14); g.lineTo(S * 0.5, S * 0.74); g.stroke();
    g.textAlign = "left";
    g.fillStyle = cyan; g.font = "700 " + (S * 0.032) + "px 'Courier New', monospace";
    g.fillText("SPEC // " + al.artist.toUpperCase(), S * 0.1, S * 0.81);
    fitText(g, al.album.toUpperCase(), S * 0.8, S * 0.072, (p) => "700 " + p + "px 'Courier New', monospace");
    g.fillStyle = white; g.fillText(al.album.toUpperCase(), S * 0.1, S * 0.89);
  },

  // 2008 Indie Pop: crisp Polaroid border framing a bold colorful coral & indigo sky
  polaroidPop(g, S, [white, coral, navy], r, al) {
    g.fillStyle = white; g.fillRect(0, 0, S, S);
    const px = S * 0.08, py = S * 0.07, pw = S * 0.84, ph = S * 0.7;
    const grd = g.createLinearGradient(px, py, px + pw, py + ph);
    grd.addColorStop(0, navy); grd.addColorStop(0.55, coral); grd.addColorStop(1, "#fde047");
    g.fillStyle = grd; g.fillRect(px, py, pw, ph);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.beginPath(); g.arc(S * 0.65, S * 0.32, S * 0.16, 0, Math.PI * 2); g.fill();
    g.fillStyle = navy; g.beginPath(); g.moveTo(px, py + ph); g.lineTo(px + pw * 0.38, py + ph * 0.58); g.lineTo(px + pw * 0.7, py + ph * 0.72); g.lineTo(px + pw, py + ph * 0.48); g.lineTo(px + pw, py + ph); g.closePath(); g.fill();
    g.textAlign = "left";
    g.fillStyle = navy; g.font = "700 " + (S * 0.034) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.85);
    fitText(g, al.album, S * 0.84, S * 0.068, (p) => "italic 700 " + p + "px Georgia, serif");
    g.fillStyle = coral; g.fillText(al.album, S * 0.08, S * 0.93);
    addGrain(g, S, r, 10);
  },

  // 2014 Indie Rock: nocturnal harbour moon reflection
  moon(g, S, [bg, accent, light], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, bg); sky.addColorStop(0.62, hexA(accent, 0.45)); sky.addColorStop(0.62, "#04070e"); sky.addColorStop(1, bg);
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    g.fillStyle = light; g.beginPath(); g.arc(S * 0.66, S * 0.28, S * 0.11, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 24; i++) {
      const y = S * 0.64 + i * S * 0.014;
      g.fillStyle = hexA(light, 0.48 - i * 0.016);
      const w = S * (0.22 - i * 0.006) * (0.7 + r() * 0.6);
      g.fillRect(S * 0.66 - w / 2, y, w, S * 0.004);
    }
    g.textAlign = "left";
    g.fillStyle = accent; g.font = "600 " + (S * 0.034) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.14);
    fitText(g, al.album, S * 0.72, S * 0.088, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = light; g.fillText(al.album, S * 0.08, S * 0.24);
    addGrain(g, S, r, 14);
  },

  // 2015 Progressive Metal: pitch-black total solar eclipse with fiery gold corona
  solarEclipse(g, S, [bg, gold, cream], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    const corona = g.createRadialGradient(S * 0.5, S * 0.46, S * 0.18, S * 0.5, S * 0.46, S * 0.42);
    corona.addColorStop(0, cream); corona.addColorStop(0.25, gold); corona.addColorStop(0.6, hexA(gold, 0.15)); corona.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = corona; g.fillRect(0, 0, S, S);
    g.fillStyle = "#030407"; g.beginPath(); g.arc(S * 0.5, S * 0.46, S * 0.21, 0, Math.PI * 2); g.fill();
    g.strokeStyle = cream; g.lineWidth = S * 0.005; g.beginPath(); g.arc(S * 0.5, S * 0.46, S * 0.212, -0.8, 0.7); g.stroke();
    g.textAlign = "center";
    g.fillStyle = gold; g.font = "700 " + (S * 0.032) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase().split("").join(" "), S * 0.5, S * 0.82);
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.064, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = cream; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.9);
  },

  // 2016 Dream Pop: lush iridescent bokeh glow
  bloom(g, S, [bg, pink, cyan], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.save(); g.filter = "blur(" + (S * 0.065) + "px)";
    for (let i = 0; i < 8; i++) {
      g.fillStyle = hexA(i % 2 ? pink : cyan, 0.62);
      g.beginPath(); g.arc(S * (0.15 + r() * 0.7), S * (0.15 + r() * 0.65), S * (0.14 + r() * 0.16), 0, Math.PI * 2); g.fill();
    }
    g.restore();
    g.textAlign = "center";
    fitText(g, al.album, S * 0.82, S * 0.092, (p) => "italic 300 " + p + "px Georgia, serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album, S * 0.5, S * 0.52);
    g.font = "600 " + (S * 0.032) + "px 'Segoe UI', sans-serif";
    g.fillStyle = "rgba(255,255,255,0.85)"; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.59);
    addGrain(g, S, r, 16);
  },

  // 2018 Modern Hip-Hop: dramatic stark crimson & obsidian vertical split editorial sleeve
  editorialSplit(g, S, [bg, red, white], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.fillStyle = red; g.fillRect(S * 0.5, 0, S * 0.5, S);
    g.fillStyle = white; g.fillRect(S * 0.22, S * 0.22, S * 0.56, S * 0.56);
    g.fillStyle = bg; g.fillRect(S * 0.25, S * 0.25, S * 0.5, S * 0.5);
    g.fillStyle = red; g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.13, 0, Math.PI * 2); g.fill();
    g.textAlign = "center";
    g.fillStyle = white; g.font = "800 " + (S * 0.044) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.13);
    fitText(g, al.album.toUpperCase(), S * 0.86, S * 0.068, (p) => "800 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = white; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.9);
    addGrain(g, S, r, 12);
  },

  // 2019 Synthwave Pop: vivid hot-magenta & cyan perspective grid
  grid(g, S, [bg, pink, cyan], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S * 0.55);
    sky.addColorStop(0, bg); sky.addColorStop(1, hexA(pink, 0.55));
    g.fillStyle = sky; g.fillRect(0, 0, S, S * 0.55); g.fillStyle = bg; g.fillRect(0, S * 0.55, S, S * 0.45);
    const sun = g.createLinearGradient(0, S * 0.18, 0, S * 0.55);
    sun.addColorStop(0, cyan); sun.addColorStop(1, pink);
    g.fillStyle = sun; g.beginPath(); g.arc(S * 0.5, S * 0.55, S * 0.21, Math.PI, 0); g.fill();
    g.strokeStyle = cyan; g.lineWidth = S * 0.0035;
    for (let i = 0; i < 12; i++) { const y = S * 0.55 + Math.pow(i / 12, 2) * S * 0.45; g.globalAlpha = 0.28 + i / 18; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let i = -10; i <= 10; i++) { g.globalAlpha = 0.6; g.beginPath(); g.moveTo(S * 0.5 + i * S * 0.02, S * 0.55); g.lineTo(S * 0.5 + i * S * 0.16, S); g.stroke(); }
    g.globalAlpha = 1;
    g.textAlign = "center";
    g.fillStyle = cyan; g.font = "700 " + (S * 0.036) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.13);
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.095, (p) => "italic 900 " + p + "px Impact, sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album.toUpperCase(), S * 0.5, S * 0.89);
  },

  // 2021 Electronic/Alt: iridescent kinetic emerald dot-matrix wave
  dots(g, S, [bg, green, mint], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    const step = S / 20;
    for (let y = step; y < S * 0.78; y += step) for (let x = step; x < S; x += step) {
      const wave = Math.sin(x * 0.012 + y * 0.008) * 0.5 + 0.5;
      const rad = step * (0.1 + wave * 0.36);
      g.fillStyle = wave > 0.7 ? mint : green;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    g.textAlign = "left";
    g.fillStyle = mint; g.font = "700 " + (S * 0.034) + "px 'Courier New', monospace";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.84);
    fitText(g, al.album, S * 0.84, S * 0.075, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album, S * 0.08, S * 0.92);
  },

  // 2022 Post-Punk: brutalist obsidian & electric cyan slash + stark condensed type
  brutalistPunk(g, S, [bg, cyan, white], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.strokeStyle = hexA(white, 0.16); g.lineWidth = S * 0.004;
    for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, S * i * 0.2); g.lineTo(S, S * i * 0.2); g.stroke(); }
    g.fillStyle = cyan; g.beginPath(); g.moveTo(S * 0.68, 0); g.lineTo(S * 0.84, 0); g.lineTo(S * 0.32, S); g.lineTo(S * 0.16, S); g.closePath(); g.fill();
    g.textAlign = "left";
    fitText(g, al.artist.toUpperCase(), S * 0.84, S * 0.085, (p) => "900 " + p + "px Impact, sans-serif");
    g.fillStyle = white; g.fillText(al.artist.toUpperCase(), S * 0.07, S * 0.16);
    fitText(g, al.album.toUpperCase(), S * 0.84, S * 0.075, (p) => "700 " + p + "px 'Courier New', monospace");
    g.fillStyle = white; g.fillText(al.album.toUpperCase(), S * 0.07, S * 0.91);
    addGrain(g, S, r, 18);
  },

  // 2023 Indie Rock: twilight crimson-to-gold horizon over mountain silhouettes
  sunset(g, S, [bg, rose, gold], r, al) {
    const sky = g.createLinearGradient(0, 0, 0, S * 0.72);
    sky.addColorStop(0, bg); sky.addColorStop(0.58, rose); sky.addColorStop(1, gold);
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    g.fillStyle = gold; g.beginPath(); g.arc(S * 0.5, S * 0.56, S * 0.17, 0, Math.PI * 2); g.fill();
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = layer === 2 ? bg : hexA(bg, 0.45 + layer * 0.25);
      g.beginPath(); g.moveTo(0, S); let y = S * (0.55 + layer * 0.09);
      for (let x = 0; x <= S; x += S / 12) { y += (r() - 0.5) * S * 0.07; g.lineTo(x, Math.min(S * 0.82, Math.max(S * 0.46, y))); }
      g.lineTo(S, S); g.closePath(); g.fill();
    }
    g.textAlign = "left";
    g.fillStyle = gold; g.font = "700 " + (S * 0.034) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.14);
    fitText(g, al.album, S * 0.84, S * 0.088, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album, S * 0.08, S * 0.24);
    addGrain(g, S, r, 16);
  },

  // 2024 Modern Metal: gothic architectural arches + blood-crimson moon disc
  cathedralMetal(g, S, [bg, red, silver], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    g.fillStyle = red; g.beginPath(); g.arc(S * 0.5, S * 0.4, S * 0.22, 0, Math.PI * 2); g.fill();
    // Pointed gothic arch silhouettes
    g.strokeStyle = silver; g.lineWidth = S * 0.012;
    for (let i = 0; i < 3; i++) {
      const w = S * (0.38 - i * 0.08);
      g.beginPath(); g.moveTo(S * 0.5 - w, S * 0.84); g.lineTo(S * 0.5 - w, S * 0.46);
      g.quadraticCurveTo(S * 0.5 - w, S * 0.22, S * 0.5, S * (0.14 + i * 0.06));
      g.quadraticCurveTo(S * 0.5 + w, S * 0.22, S * 0.5 + w, S * 0.46);
      g.lineTo(S * 0.5 + w, S * 0.84); g.stroke();
    }
    g.textAlign = "center";
    fitText(g, al.artist.toUpperCase(), S * 0.8, S * 0.06, (p) => "700 " + p + "px Georgia, serif");
    g.fillStyle = silver; g.fillText(al.artist.toUpperCase(), S * 0.5, S * 0.91);
    addGrain(g, S, r, 22);
  },

  // 2025 Hip-Hop/R&B: liquid-chrome obsidian ribbons with electric violet rim light
  liquidChrome(g, S, [bg, violet, silver], r, al) {
    g.fillStyle = bg; g.fillRect(0, 0, S, S);
    for (let l = 0; l < 6; l++) {
      const grd = g.createLinearGradient(0, S * (0.2 + l * 0.08), S, S * (0.7 - l * 0.05));
      grd.addColorStop(0, l % 2 ? violet : silver); grd.addColorStop(0.5, "#ffffff"); grd.addColorStop(1, bg);
      g.strokeStyle = grd; g.lineWidth = S * (0.045 - l * 0.005); g.globalAlpha = 0.78 - l * 0.08;
      g.beginPath(); g.moveTo(-S * 0.1, S * (0.35 + l * 0.07));
      g.bezierCurveTo(S * 0.3, S * (0.1 + l * 0.09), S * 0.65, S * (0.85 - l * 0.06), S * 1.1, S * (0.42 + l * 0.05));
      g.stroke();
    }
    g.globalAlpha = 1;
    g.textAlign = "left";
    g.fillStyle = silver; g.font = "700 " + (S * 0.036) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.14);
    fitText(g, al.album.toLowerCase(), S * 0.84, S * 0.095, (p) => "300 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album.toLowerCase(), S * 0.08, S * 0.9);
  },

  // 2025 Modern Pop: sun-drenched coral-magenta-sky vibrant gradient pop editorial
  ultraPop(g, S, [pink, sky, cream], r, al) {
    const grd = g.createLinearGradient(0, 0, S, S);
    grd.addColorStop(0, pink); grd.addColorStop(0.52, "#a855f7"); grd.addColorStop(1, sky);
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    // Crisp overlapping glowing solar discs
    g.fillStyle = "rgba(255,255,255,0.22)"; g.beginPath(); g.arc(S * 0.72, S * 0.3, S * 0.28, 0, Math.PI * 2); g.fill();
    g.fillStyle = cream; g.beginPath(); g.arc(S * 0.36, S * 0.48, S * 0.18, 0, Math.PI * 2); g.fill();
    g.fillStyle = pink; g.beginPath(); g.arc(S * 0.42, S * 0.48, S * 0.11, 0, Math.PI * 2); g.fill();
    g.textAlign = "left";
    g.fillStyle = cream; g.font = "800 " + (S * 0.038) + "px 'Segoe UI', sans-serif";
    g.fillText(al.artist.toUpperCase(), S * 0.08, S * 0.13);
    fitText(g, al.album, S * 0.84, S * 0.092, (p) => "800 " + p + "px 'Segoe UI', sans-serif");
    g.fillStyle = "#ffffff"; g.fillText(al.album, S * 0.08, S * 0.89);
    addGrain(g, S, r, 10);
  },
};

async function cover(album, size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const r = rng(album.artist + "|" + album.album + "|" + album.year);
  const fn = sleeves[album.style] || sleeves.moon;
  fn(g, size, album.colors, r, album);
  return c.toDataURL("image/jpeg", size >= 1000 ? 0.91 : 0.84);
}
`;

async function main() {
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true, sandbox: true } });
  await window.loadURL("data:text/html,<!doctype html><title>covers</title>");
  await window.webContents.executeJavaScript(pageCode + "; window.cover = cover; 0");
  for (const album of plan.albums) {
    const dir = path.join(folder, safe(album.compilation ? "Various Artists" : album.artist), safe(album.album));
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, size] of [["cover.jpg", 1000], ["cover-embed.jpg", 500]]) {
      const url = await window.webContents.executeJavaScript(`cover(${JSON.stringify(album)}, ${size})`);
      fs.writeFileSync(path.join(dir, name), Buffer.from(url.split(",")[1], "base64"));
    }
    console.log(`  cover: ${album.year} [${album.genre}] ${album.artist} - ${album.album}`);
  }
  window.destroy();
}

app.disableHardwareAcceleration();
app.whenReady().then(main).then(() => app.quit(), (error) => { console.error(error); app.exit(1); });
