/*
 * A first check that a built copy works on Linux: starts it with a throwaway data folder and a folder of two made-up
 * test tones, then, through the page itself, reads the version, imports the folder, plays a song, switches sharing on
 * and off, and saves pictures of the window. Then it rips a made-up disc image to MP3 (the CD helper offers the file named in
 * MEDIAVERSE_TEST_CD_IMAGE as a drive) and converts the test tones to MP3.
 *
 *   xvfb-run -a node tools/linux/smoke.cjs /usr/bin/mediaverse-studio <output-folder>
 *
 * Exits with 1 when the program does not start, the library does not import, or sharing, ripping or
 * converting fails. Whether sound advanced is
 * reported only: a build machine has no sound card.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const program = process.argv[2] || "/usr/bin/mediaverse-studio";
const out = path.resolve(process.argv[3] || "smoke");
const port = 9333;
const base = fs.mkdtempSync(path.join(os.tmpdir(), "mv-smoke-"));
const music = path.join(base, "music");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A short mono 16-bit tone as a WAV file. */
function tone(file, hertz, seconds = 8, rate = 44100) {
  const samples = rate * seconds;
  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hertz * i) / rate) * 6000), 44 + i * 2);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

/** A two-track audio disc as a .bin and .cue pair: the sound of two tones, 12 seconds each. */
function discImage(folder) {
  const tracks = [392, 494].map((hertz) => {
    const frames = 12 * 44100;
    const data = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i += 1) {
      const value = Math.round(Math.sin((2 * Math.PI * hertz * i) / 44100) * 6000);
      data.writeInt16LE(value, i * 4);
      data.writeInt16LE(-value, i * 4 + 2);
    }
    return data;
  });
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "disc.bin"), Buffer.concat(tracks));
  const cue = path.join(folder, "disc.cue");
  fs.writeFileSync(cue, 'FILE "disc.bin" BINARY\n  TRACK 01 AUDIO\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    INDEX 01 00:12:00\n');
  return cue;
}

/** Every file under a folder, as paths relative to it. */
const filesIn = (folder) => fs.readdirSync(folder, { recursive: true }).map(String).sort();

/** Runs a command that works as a background job, inside the page, and answers with what it finished with. */
const job = (command, args) => `(async () => {
  const finished = new Map();
  let tell = () => {};
  const stop = window.mediaVerse.listen("job-finished", ({ payload }) => { finished.set(payload.job_id, payload); tell(); });
  try {
    const started = await window.mediaVerse.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)});
    if (!started.ok) return started;
    const until = Date.now() + 50000;
    while (!finished.has(started.result.job_id) && Date.now() < until) await new Promise((resolve) => { tell = resolve; setTimeout(resolve, 500); });
    return finished.get(started.result.job_id) ?? { ok: false, error: "did not finish in time" };
  } finally { if (typeof stop === "function") stop(); }
})()`;

/** The DevTools connection to the program's own page. */
async function connect() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = pages.find((p) => p.type === "page" && p.url.endsWith("index.html"));
      if (page) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          socket.onopen = resolve;
          socket.onerror = reject;
        });
        const pending = new Map();
        let id = 0;
        socket.onmessage = (event) => {
          const message = JSON.parse(event.data);
          pending.get(message.id)?.(message);
          pending.delete(message.id);
        };
        const send = (method, params = {}) =>
          new Promise((resolve, reject) => {
            const number = (id += 1);
            const timer = setTimeout(() => reject(new Error(`${method} did not answer.`)), 60_000);
            pending.set(number, (message) => {
              clearTimeout(timer);
              if (message.error) reject(new Error(message.error.message));
              else resolve(message.result);
            });
            socket.send(JSON.stringify({ id: number, method, params }));
          });
        const run = async (expression) => {
          const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
          return answer.result.value;
        };
        return { send, run, close: () => socket.close() };
      }
    } catch {
      // not listening yet
    }
    await wait(500);
  }
  throw new Error("The program's window did not appear within a minute.");
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  tone(path.join(music, "Test Band", "Test Album", "01 - First Tone.wav"), 440);
  tone(path.join(music, "Test Band", "Test Album", "02 - Second Tone.wav"), 523);
  const disc = discImage(path.join(base, "disc"));
  // A drive has to be checked before it may rip. The disc image has no read offset to find, so its check is written down here.
  const identity = { vendor: "libcdio", model: "CDRWIN", revision: "2.4.", connection: "unknown" };
  const profile = { identity, read_offset: { value: 0, provenance: "manual" }, offset_evidence: null, cache: null, max_transfer_sectors: null, repeat_reads_agree: null, app_version: "smoke", notes: "" };
  fs.mkdirSync(path.join(base, "data", "drive-profiles"), { recursive: true });
  fs.writeFileSync(path.join(base, "data", "drive-profiles", "libcdio_cdrwin_unknown.json"), JSON.stringify(profile));
  const log = fs.openSync(path.join(out, "program.log"), "w");
  const child = spawn(program, [`--remote-debugging-port=${port}`], {
    env: { ...process.env, MEDIAVERSE_USER_DATA: path.join(base, "data"), MEDIAVERSE_TEST_CD_IMAGE: disc },
    stdio: ["ignore", log, log],
    detached: true,
  });
  const failures = [];
  const check = (label, passed, detail = "") => {
    console.log(`${passed ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
    if (!passed) failures.push(label);
  };
  let page;
  try {
    page = await connect();
    const shot = async (file) => {
      const picture = await page.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(out, `${file}.png`), Buffer.from(picture.data, "base64"));
    };
    await wait(4000);
    check("window opened", true);
    console.log("about:", await page.run("window.mediaVerse.about().then((a) => JSON.stringify(a))"));
    const imported = await page.run(`window.mediaVerse.invoke("import_collection", { root: ${JSON.stringify(music)} })`);
    check("music folder imported", imported.ok && imported.result?.track_count === 2, JSON.stringify(imported.error ?? imported.result?.track_count));
    const song = path.join(music, "Test Band", "Test Album", "01 - First Tone.wav");
    const played = await page.run(`(async () => {
      const audio = new Audio("mediaverse-media://library/?path=" + encodeURIComponent(${JSON.stringify(song)}));
      try { await audio.play(); } catch (error) { return { error: String(error) }; }
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const seconds = audio.currentTime; audio.pause();
      return { seconds, duration: audio.duration };
    })()`);
    check("song file read by the player", Math.round(played.duration ?? 0) === 8, JSON.stringify(played));
    console.log(`note playback position after 3 s: ${played.seconds ?? "none"}`);
    const drives = await page.run(`window.mediaVerse.invoke("list_drives", {}).then((r) => JSON.stringify(r))`);
    check("CD helper lists the disc image", drives.includes("disc.cue"), drives.slice(0, 300));
    const outputs = await page.run(`window.mediaVerse.invoke("native_audio_devices", {}).then((r) => JSON.stringify(r))`);
    check("exclusive sound output available", /"available":true/.test(outputs), outputs.slice(0, 300));
    const ripped = await page.run(job("rip_disc", { device: disc, secure: true, archive: false, mp3: true, metadata: { album: "Disc Album", album_artist: "Disc Band", artist: "Disc Band", tracks: [{ number: 1, title: "One" }, { number: 2, title: "Two" }] } }));
    const copies = filesIn(music).filter((file) => file.includes("Disc Album") && file.endsWith(".mp3"));
    check("disc ripped to MP3", ripped.ok && copies.length === 2, JSON.stringify(ripped.error ?? copies));
    const converted = await page.run(job("convert_to_mp3", {}));
    const tones = filesIn(music).filter((file) => file.includes("Test Album"));
    check("songs converted to MP3", converted.ok && tones.filter((file) => file.endsWith(".mp3")).length === 2 && !tones.some((file) => file.endsWith(".wav")), JSON.stringify(converted.error ?? tones));
    const shared = await page.run("window.mediaVerse.share.setEnabled(true).then(() => window.mediaVerse.share.status()).then((s) => JSON.stringify(s))");
    check("sharing switched on", /"running":true/.test(shared), shared.replace(/"addresses":\[[^\]]*\],?/, "").slice(0, 300));
    await page.run("window.mediaVerse.share.setEnabled(false).then(() => true)");
    await page.run("localStorage.setItem('mediaverse.welcome-seen', '1'); setTimeout(() => location.reload(), 50); true");
    await wait(8000);
    await shot("1-home");
    for (const [number, name] of [[2, "library"], [3, "settings"]]) {
      await page.run(`document.querySelector('[data-page=${name}]')?.click(); true`);
      await wait(3000);
      await shot(`${number}-${name}`);
    }
  } catch (error) {
    check("ran to the end", false, error.message);
  } finally {
    page?.close();
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
    await wait(1500);
    fs.closeSync(log);
    console.log("--- program log (last 60 lines)");
    console.log(fs.readFileSync(path.join(out, "program.log"), "utf8").split("\n").slice(-60).join("\n"));
  }
  process.exit(failures.length ? 1 : 0);
}

main();
