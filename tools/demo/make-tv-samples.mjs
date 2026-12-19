/*
 * Makes the TV app's sample songs (web/app/tv/public/samples/*.mp3) from the generated audio in web/app/tv/demo.ts,
 * with the project's own LAME. Run it again after changing the sample albums:
 *
 *   node tools/demo/make-tv-samples.mjs third_party/build/lame-4.1/x64/Release/lame.exe
 *
 * 44.1 kHz stereo MP3 at 64 kbps: the most widely supported kind of file, about 6 MB in all.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_ALBUMS, buildSampleWav, sampleFile } from "../../web/app/tv/demo.ts";

const lame = path.resolve(process.argv[2]);
const out = fileURLToPath(new URL("../../web/app/tv/public/", import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mv-tv-samples-"));
fs.mkdirSync(path.join(out, "samples"), { recursive: true });

/** buildSampleWav's 22.05 kHz mono as 44.1 kHz stereo (a point halfway between each two samples). */
function stereo44(mono) {
  const from = Buffer.from(mono.buffer, mono.byteOffset, mono.byteLength);
  const count = (from.length - 44) / 2;
  const to = Buffer.alloc(44 + count * 8);
  from.copy(to, 0, 0, 44);
  to.writeUInt32LE(36 + count * 8, 4);
  to.writeUInt16LE(2, 22);
  to.writeUInt32LE(44100, 24);
  to.writeUInt32LE(44100 * 4, 28);
  to.writeUInt16LE(4, 32);
  to.writeUInt32LE(count * 8, 40);
  for (let i = 0; i < count; i += 1) {
    const here = from.readInt16LE(44 + i * 2);
    const next = i + 1 < count ? from.readInt16LE(46 + i * 2) : here;
    const between = Math.round((here + next) / 2);
    const at = 44 + i * 8;
    to.writeInt16LE(here, at);
    to.writeInt16LE(here, at + 2);
    to.writeInt16LE(between, at + 4);
    to.writeInt16LE(between, at + 6);
  }
  return to;
}

try {
  for (const album of DEMO_ALBUMS) {
    album.tracks.forEach((track, index) => {
      const wav = path.join(work, "song.wav");
      fs.writeFileSync(wav, stereo44(buildSampleWav(track.seconds, track.seed)));
      execFileSync(lame, ["--quiet", "--cbr", "-b", "64", "-m", "j", "-q", "2", wav, path.join(out, sampleFile(album.key, index + 1))]);
    });
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
