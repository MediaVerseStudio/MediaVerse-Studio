// Development aid: starts the real app with a throwaway data folder and a made-up library, and checks that songs that cannot be played are skipped, that
// several in a row stop the music where the trouble began, that Play then tries again, that Auto-DJ adds songs that sound alike once the library is measured,
// and that a second copy stops and brings the first one's window forward. The sound is muted. Run:
//   npx electron scripts/check-bad-songs.cjs <output-dir>
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const second = process.env.MEDIAVERSE_CHECK_SECOND;
const base = second || fs.mkdtempSync(path.join(os.tmpdir(), "mediaverse-bad-songs-"));
const flags = process.argv.slice(1).filter((a) => a.startsWith("--")); // such as --no-sandbox, which some Linux systems need
const given = process.argv.slice(1).filter((a) => !a.startsWith("--"))[1];
const out = path.resolve(given || path.join(base, "out"));
const music = path.join(base, "music");
app.setPath("userData", path.join(base, "data"));
app.commandLine.appendSwitch("mute-audio");
require("../electron/main.js");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};

/** Short notes with the given pitch, speed and brightness, as a stereo WAV file. */
function notes(file, { hertz = 440, bpm = 120, overtones = 1, seconds = 12 }) {
  const rate = 44100;
  const data = Buffer.alloc(44 + rate * seconds * 4);
  data.write("RIFF", 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < rate * seconds; i += 1) {
    const into = (i % Math.round((rate * 60) / bpm)) / rate;
    let value = 0;
    for (let h = 1; h <= overtones; h += 1) value += Math.sin((2 * Math.PI * hertz * h * i) / rate) / h;
    const sample = Math.round(value * Math.exp(-into * 10) * 9000);
    data.writeInt16LE(sample, 44 + i * 4);
    data.writeInt16LE(sample, 46 + i * 4);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

async function until(test, ms, what) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await test()) return true;
    await wait(100);
  }
  check(false, `${what} (nothing after ${ms / 1000} s)`);
  return false;
}

async function main() {
  const junk = (file) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(40_000, "not music "));
  };
  // Mixed: good, bad, bad, good, good. Broken: good, then six bad, then good.
  const mixed = path.join(music, "Mixed Band", "Mixed");
  for (const n of [1, 4, 5]) notes(path.join(mixed, `0${n} Good ${n}.wav`), { hertz: 300 + n * 20 });
  for (const n of [2, 3]) junk(path.join(mixed, `0${n} Bad ${n}.wav`));
  const broken = path.join(music, "Broken Band", "Broken");
  for (const n of [1, 8]) notes(path.join(broken, `0${n} Good ${n}.wav`), { hertz: 500 });
  for (const n of [2, 3, 4, 5, 6, 7]) junk(path.join(broken, `0${n} Bad ${n}.wav`));
  // Two kinds of sound, for the Auto-DJ.
  for (let n = 0; n < 20; n += 1) {
    notes(path.join(music, `Bright ${n}`, "One", `01 Bright song ${n}.wav`), { hertz: 430 + n * 2, bpm: 122 + (n % 8), overtones: 18 });
  }
  for (let n = 0; n < 8; n += 1) {
    notes(path.join(music, `Dull ${n}`, "One", `01 Dull song ${n}.wav`), { hertz: 180 + n * 4, bpm: 82 + n });
  }
  fs.mkdirSync(out, { recursive: true });

  await app.whenReady();
  let win;
  await until(() => (win = BrowserWindow.getAllWindows()[0]), 10_000, "a window");
  const run = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  await until(() => run("document.readyState === 'complete'").catch(() => false), 15_000, "the page");
  await wait(1500);
  await run(`localStorage.setItem('mediaverse.welcome-seen', '1'); localStorage.setItem('mediaverse.auto-dj.v1', 'on'); window.mediaVerse.invoke('import_collection', { root: ${JSON.stringify(music)} }).then((r) => r.ok)`);
  await run("location.reload()");
  await wait(2500);
  const ask = (command, args = {}) => run(`window.mediaVerse.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((r) => r.ok ? r.result : { error: r.error })`);
  const library = await ask("library_snapshot");
  check(library.tracks?.length === 41, `the library holds every file, bad ones too (${library.tracks?.length})`);

  /** Puts a queue in the player's saved state and starts it at `index`. */
  const start = async (folder, index, position = 0) => {
    const items = fs.readdirSync(folder).sort().map((f) => ({ title: f.slice(3, -4), artist: path.basename(path.dirname(folder)), album: path.basename(folder), source_uri: path.join(folder, f) }));
    // The page saves its own queue as it closes, so the new one is written just after that.
    await run(`addEventListener('pagehide', () => { localStorage.setItem('mediaverse.player.v1', ${JSON.stringify(JSON.stringify({ items, index, seconds: position, shuffle: false, repeat: "off" }))}); localStorage.removeItem('mediaverse.player-position.v1'); }); location.reload(); 0`);
    await wait(2500);
    await run(`window.__said = []; new MutationObserver(() => window.__said.push(document.querySelector('#status').textContent)).observe(document.querySelector('#status'), { childList: true, characterData: true, subtree: true });
      document.querySelector('#player-play').click()`);
  };
  const now = () => run(`(() => { const a = [...document.querySelectorAll('audio')].find((x) => !x.paused); return { title: document.querySelector('#player-title').textContent, detail: document.querySelector('#player-detail').textContent, playing: !!a && a.currentTime > 0, time: a ? a.currentTime : 0, said: window.__said }; })()`);

  await start(mixed, 0);
  await until(async () => (await now()).playing, 8000, "the first song");
  await run("document.querySelector('#player-next').click()"); // straight onto a bad one
  await until(async () => { const s = await now(); return s.playing && s.title === "Good 4"; }, 8000, "the two bad songs skipped");
  let state = await now();
  check(state.title === "Good 4" && state.playing, `two bad songs were skipped: now ${state.title}`);
  check(state.said.some((t) => t.includes("Skipped “Bad 3”")), `it says so: ${JSON.stringify(state.said)}`);
  await shot("skipped");

  // Into a bad song from the song before it ending by itself (the hand-over between the two audio elements).
  await start(mixed, 0);
  await until(async () => (await now()).playing, 8000, "the first song again");
  await run("[...document.querySelectorAll('audio')].find((a) => !a.paused).currentTime = 10");
  await until(async () => { const s = await now(); return s.playing && s.title === "Good 4"; }, 10_000, "bad songs after a song that ended");
  check((await now()).title === "Good 4", "bad songs after a song that ended by itself are skipped too");

  await start(broken, 1);
  await until(async () => (await now()).said.some((t) => t.startsWith("Stopped")), 10_000, "stopping after several");
  await wait(800);
  state = await now();
  check(state.title === "Bad 2" && !state.playing, `five bad songs in a row stop the music, back at the first: ${state.title}`);
  await shot("stopped");
  // The file is put right (the drive is back): Play tries it again.
  notes(path.join(broken, "02 Bad 2.wav"), { hertz: 500 });
  await run("document.querySelector('#player-play').click()");
  await until(async () => (await now()).playing, 8000, "trying again");
  state = await now();
  check(state.title === "Bad 2" && state.playing, "Play opens the song again once it can be read");

  // Auto-DJ by sound: nothing has tags here, so only the sound can tell the two kinds apart.
  await ask("scan_library_loudness");
  await until(async () => { const s = await ask("library_loudness_status"); return !s.running && s.measured >= 20; }, 60_000, "measuring");
  const status = await ask("library_loudness_status");
  check(status.without_profile === 0, `every measured song has a sound profile (${status.measured} measured)`);
  const alike = await ask("similar_songs", { path: path.join(music, "Bright 3", "One", "01 Bright song 3.wav"), count: 7 });
  check(alike.songs?.length === 7 && alike.songs.every((s) => s.includes("Bright")), "the songs that sound most alike are the bright ones");
  await start(path.join(music, "Bright 3", "One"), 0);
  await wait(2500);
  const queue = await run("JSON.parse(localStorage.getItem('mediaverse.player.v1')).items.map((i) => i.source_uri)");
  console.log("     Auto-DJ added:", queue.slice(1).map((u) => u.slice(music.length + 1)).join(", ") || "nothing");
  // There is a little chance in the choice, so five of the six is enough.
  check(queue.length === 7 && queue.slice(1).filter((u) => u.includes("Bright")).length >= 5, "Auto-DJ went on with songs that sound alike");

  // The added songs are taken out again, one by one: that must not bring in others.
  await run("document.querySelector('#player-cover, #player-title')?.click()");
  await wait(800);
  for (let n = 0; n < 6; n += 1) {
    await run("[...document.querySelectorAll('.np-queue-remove')].at(-1)?.click()");
    await wait(250);
  }
  await wait(1500);
  const kept = await run("JSON.parse(localStorage.getItem('mediaverse.player.v1')).items.length");
  check(kept === 1, `songs taken out of the queue stay out (${kept} left)`);

  // The notice for a new version, as it looks, and the live release list.
  console.log("     release list:", JSON.stringify(await run("window.mediaVerse.checkUpdate()")));
  await run(`localStorage.setItem('mediaverse.update-check.v1', JSON.stringify({ on: true, at: Date.now(), asked: (${JSON.stringify(require("../package.json").version)}), found: '9.9.9', page: 'https://mediaverse.studio/download.html' })); location.reload(); 0`);
  await wait(2500);
  check(await run("!document.querySelector('#update-notice').hidden && document.querySelector('#update-notice').textContent.includes('9.9.9')"), "a newer version is told about");
  await shot("update");
  await run("document.querySelector('#update-notice .secondary').click()");
  check(await run("document.querySelector('#update-notice').hidden"), "and can be put away");
  await run("document.querySelector('[data-page=settings]').click(); document.querySelector('[data-settings-section=about]')?.click()");
  await wait(600);
  await shot("about");

  // A second copy with the same data folder.
  win.minimize();
  await wait(600);
  const begun = Date.now();
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [...flags, __filename], { env: { ...process.env, MEDIAVERSE_CHECK_SECOND: base }, stdio: "inherit" });
    const late = setTimeout(() => { child.kill(); resolve("still running"); }, 15_000);
    child.on("exit", (c) => { clearTimeout(late); resolve(c); });
  });
  check(code === 0, `a second copy stops by itself (exit ${code} after ${Date.now() - begun} ms)`);
  await wait(800);
  check(!win.isMinimized() && win.isVisible(), "and the open window comes forward");
  check((await ask("library_snapshot")).tracks?.length === 41, "and the first copy still answers");
}

if (!second) {
  main()
    .catch((error) => { console.error(error); failed += 1; })
    .finally(() => {
      console.log(failed ? `${failed} check(s) failed` : "all checks passed");
      console.log("pictures:", out);
      process.exitCode = failed ? 1 : 0;
      app.quit();
    });
}
