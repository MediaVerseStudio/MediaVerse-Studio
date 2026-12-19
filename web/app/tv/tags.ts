// Reading song details from the start of a music file on the TV (USB drives): ID3v2 (MP3), FLAC,
// Ogg Vorbis/Opus, and MP4/M4A atoms, plus embedded front cover and optional lyrics. Only what the TV app
// shows is read; anything unusual is skipped rather than guessed. When a file has no readable tags,
// `fromFileName` names it from its folders.

export type FileTags = {
  title?: string;
  artist?: string;
  album?: string;
  album_artist?: string;
  genre?: string;
  year?: number;
  track_number?: number;
  picture?: { mime: string; data: Uint8Array };
  lyrics?: string;
};

/** How many bytes from the start of the file hold the tags, given its first 10 bytes; null if not tagged. */
export function tagLength(head: Uint8Array): number | null {
  if (head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
    return 10 + synchsafe(head, 6) + (head[5] & 0x10 ? 10 : 0);
  }
  if (head.length >= 4 && head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) {
    return -1; // FLAC: the blocks have to be walked; the caller reads a generous amount
  }
  if (head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) {
    return -1; // Ogg Vorbis / Opus: packet headers near the start of the stream
  }
  if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    return -1; // MP4 / M4A: moov/udta/meta/ilst boxes
  }
  return null;
}

function synchsafe(bytes: Uint8Array, at: number): number {
  return ((bytes[at] & 0x7f) << 21) | ((bytes[at + 1] & 0x7f) << 14) | ((bytes[at + 2] & 0x7f) << 7) | (bytes[at + 3] & 0x7f);
}

function bigEndian(bytes: Uint8Array, at: number, count: number): number {
  let value = 0;
  for (let i = 0; i < count; i++) value = value * 256 + bytes[at + i];
  return value;
}

function littleEndian32(bytes: Uint8Array, at: number): number {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000;
}

const latin1 = new TextDecoder("latin1");
const utf8 = new TextDecoder("utf-8");
const utf16le = new TextDecoder("utf-16le");
const utf16be = new TextDecoder("utf-16be");

/** An ID3 text frame's value (first string only), by its encoding byte. */
function id3Text(frame: Uint8Array): string {
  if (!frame.length) return "";
  const encoding = frame[0];
  let body = frame.subarray(1);
  let text: string;
  if (encoding === 1 || encoding === 2) {
    let decoder = encoding === 2 ? utf16be : utf16le;
    if (body[0] === 0xfe && body[1] === 0xff) decoder = utf16be;
    if ((body[0] === 0xff && body[1] === 0xfe) || (body[0] === 0xfe && body[1] === 0xff)) body = body.subarray(2);
    text = decoder.decode(body.subarray(0, body.length - (body.length % 2)));
  } else {
    text = (encoding === 3 ? utf8 : latin1).decode(body);
  }
  return text.split("\u0000")[0].trim();
}

const ID3_FIELDS: Record<string, keyof FileTags> = {
  TIT2: "title", TT2: "title",
  TPE1: "artist", TP1: "artist",
  TALB: "album", TAL: "album",
  TPE2: "album_artist", TP2: "album_artist",
  TCON: "genre", TCO: "genre",
  TRCK: "track_number", TRK: "track_number",
  TYER: "year", TYE: "year", TDRC: "year", TDOR: "year",
};

function setField(tags: FileTags, field: keyof FileTags, value: string): void {
  if (!value) return;
  if (field === "year") {
    const year = Number(/\d{4}/.exec(value)?.[0]);
    if (year && !tags.year) tags.year = year;
  } else if (field === "track_number") {
    const number = parseInt(value, 10);
    if (number > 0) tags.track_number = number;
  } else if (field === "genre") {
    tags.genre = value.replace(/^\((\d+)\)$/, "").trim() || undefined; // bare ID3v1 genre numbers are dropped
  } else if (field === "lyrics") {
    const synced = /^\s*\[\d{1,3}:\d{1,2}/m;
    if (!tags.lyrics || (synced.test(value) && !synced.test(tags.lyrics))) tags.lyrics = value;
  } else if (field !== "picture") {
    (tags as Record<string, unknown>)[field] = value;
  }
}

function decodeId3TextBytes(encoding: number, body: Uint8Array): string {
  if (encoding === 1 || encoding === 2) {
    let decoder = encoding === 2 ? utf16be : utf16le;
    if (body[0] === 0xfe && body[1] === 0xff) decoder = utf16be;
    if ((body[0] === 0xff && body[1] === 0xfe) || (body[0] === 0xfe && body[1] === 0xff)) body = body.subarray(2);
    return decoder.decode(body.subarray(0, body.length - (body.length % 2)));
  }
  return (encoding === 3 ? utf8 : latin1).decode(body);
}

/** An ID3 USLT (unsynchronised/LRC-formatted lyrics) frame body. */
function id3Lyrics(frame: Uint8Array): string {
  if (frame.length < 5) return "";
  const encoding = frame[0];
  let at = 4; // skip encoding + 3-byte language
  if (encoding === 1 || encoding === 2) {
    while (at + 1 < frame.length && !(frame[at] === 0 && frame[at + 1] === 0)) at += 2;
    at += 2;
  } else {
    while (at < frame.length && frame[at] !== 0) at += 1;
    at += 1;
  }
  if (at >= frame.length) return "";
  return decodeId3TextBytes(encoding, frame.subarray(at)).replace(/\u0000/g, "").trim();
}

function deunsync(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  let w = 0;
  for (let i = 0; i < data.length; i++) {
    out[w++] = data[i];
    if (data[i] === 0xff && i + 1 < data.length && data[i + 1] === 0x00) i += 1;
  }
  return out.subarray(0, w);
}

function parseId3(bytes: Uint8Array): FileTags {
  const tags: FileTags = {};
  const version = bytes[3];
  const flags = bytes[5];
  const rawEnd = Math.min(bytes.length, 10 + synchsafe(bytes, 6));
  const area = flags & 0x80 && version === 3 ? deunsync(bytes.subarray(10, rawEnd)) : bytes.subarray(10, rawEnd);
  let at = 0;
  const end = area.length;
  if (flags & 0x40 && end >= 4) at += version >= 4 ? synchsafe(area, 0) : 4 + bigEndian(area, 0, 4); // extended header
  const idLength = version === 2 ? 3 : 4;
  const header = version === 2 ? 6 : 10;
  while (at + header <= end) {
    const id = latin1.decode(area.subarray(at, at + idLength));
    if (!/^[A-Z0-9]+$/.test(id)) break; // padding
    const size = version === 2 ? bigEndian(area, at + 3, 3) : version >= 4 ? synchsafe(area, at + 4) : bigEndian(area, at + 4, 4);
    const start = at + header;
    if (size <= 0 || start + size > end) break;
    const f2 = version >= 3 ? area[at + 9] : 0;
    const blocked = version === 3 ? (f2 & 0xc0) !== 0 : version >= 4 ? (f2 & 0x0c) !== 0 : false;
    if (!blocked) {
      let frame = area.subarray(start, start + size);
      if (version >= 4 && ((flags & 0x80) !== 0 || (f2 & 0x02) !== 0)) frame = deunsync(frame);
      if (version >= 4 && (f2 & 0x01) !== 0) frame = frame.subarray(4);
      const field = ID3_FIELDS[id];
      if (field) setField(tags, field, id3Text(frame));
      else if ((id === "APIC" || id === "PIC") && !tags.picture) tags.picture = id3Picture(frame, version === 2);
      else if (id === "USLT" || id === "ULT") setField(tags, "lyrics", id3Lyrics(frame));
    }
    at = start + size;
  }
  return tags;
}

/** The picture in an APIC (or v2.2 PIC) frame, preferring nothing: the first picture is taken. */
function id3Picture(frame: Uint8Array, old: boolean): FileTags["picture"] {
  const encoding = frame[0];
  let at = 1;
  let mime: string;
  if (old) {
    mime = latin1.decode(frame.subarray(1, 4)).toUpperCase() === "PNG" ? "image/png" : "image/jpeg";
    at = 4;
  } else {
    const zero = frame.indexOf(0, 1);
    if (zero < 0) return undefined;
    mime = latin1.decode(frame.subarray(1, zero)).toLowerCase();
    if (!mime.includes("/")) mime = `image/${mime || "jpeg"}`;
    at = zero + 1;
  }
  at += 1; // picture type
  // The description ends with one zero byte, or two for UTF-16.
  if (encoding === 1 || encoding === 2) {
    while (at + 1 < frame.length && !(frame[at] === 0 && frame[at + 1] === 0)) at += 2;
    at += 2;
  } else {
    while (at < frame.length && frame[at] !== 0) at += 1;
    at += 1;
  }
  if (at >= frame.length || (mime !== "image/jpeg" && mime !== "image/jpg" && mime !== "image/png")) return undefined;
  return { mime: mime === "image/jpg" ? "image/jpeg" : mime, data: frame.subarray(at) };
}

const VORBIS_FIELDS: Record<string, keyof FileTags> = {
  TITLE: "title",
  ARTIST: "artist",
  ALBUM: "album",
  ALBUMARTIST: "album_artist",
  "ALBUM ARTIST": "album_artist",
  GENRE: "genre",
  TRACKNUMBER: "track_number",
  DATE: "year",
  YEAR: "year",
  ORIGINALDATE: "year",
  LYRICS: "lyrics",
  SYNCEDLYRICS: "lyrics",
  UNSYNCEDLYRICS: "lyrics",
  "UNSYNCED LYRICS": "lyrics",
};

function parseFlacPicture(block: Uint8Array): FileTags["picture"] {
  if (block.length < 32) return undefined;
  let p = 4;
  const mimeLength = bigEndian(block, p, 4);
  if (p + 4 + mimeLength + 16 > block.length) return undefined;
  const mime = latin1.decode(block.subarray(p + 4, p + 4 + mimeLength)).toLowerCase();
  p += 4 + mimeLength;
  const descLength = bigEndian(block, p, 4);
  p += 4 + descLength + 16; // description + width, height, depth, colours
  if (p + 4 > block.length) return undefined;
  const size = bigEndian(block, p, 4);
  if ((mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png") && p + 4 + size <= block.length) {
    return { mime: mime === "image/jpg" ? "image/jpeg" : mime, data: block.subarray(p + 4, p + 4 + size) };
  }
  return undefined;
}

function parseVorbisComments(block: Uint8Array, tags: FileTags): void {
  if (block.length < 8) return;
  let p = 4 + littleEndian32(block, 0); // vendor string
  if (p + 4 > block.length) return;
  const count = littleEndian32(block, p);
  p += 4;
  for (let i = 0; i < count && p + 4 <= block.length; i++) {
    const size = littleEndian32(block, p);
    if (size < 0 || p + 4 + size > block.length) break;
    const entry = utf8.decode(block.subarray(p + 4, p + 4 + size));
    p += 4 + size;
    const equals = entry.indexOf("=");
    if (equals <= 0) continue;
    const name = entry.slice(0, equals).toUpperCase();
    const val = entry.slice(equals + 1).trim();
    const field = VORBIS_FIELDS[name];
    if (field) setField(tags, field, val);
    else if (name === "METADATA_BLOCK_PICTURE" && !tags.picture) {
      try {
        const raw = atob(val);
        const bytes = new Uint8Array(raw.length);
        for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
        tags.picture = parseFlacPicture(bytes);
      } catch {
        // invalid base64 picture: ignore
      }
    }
  }
}

function parseFlac(bytes: Uint8Array): FileTags {
  const tags: FileTags = {};
  let at = 4;
  while (at + 4 <= bytes.length) {
    const last = (bytes[at] & 0x80) !== 0;
    const type = bytes[at] & 0x7f;
    const length = bigEndian(bytes, at + 1, 3);
    const start = at + 4;
    if (start + length > bytes.length) break;
    const block = bytes.subarray(start, start + length);
    if (type === 4) parseVorbisComments(block, tags);
    else if (type === 6 && !tags.picture) tags.picture = parseFlacPicture(block);
    if (last) break;
    at = start + length;
  }
  return tags;
}

function parseOgg(bytes: Uint8Array): FileTags {
  const tags: FileTags = {};
  let at = 0;
  let packetChunks: Uint8Array[] = [];
  let seen = 0;
  while (at + 27 <= bytes.length && seen < 3) {
    if (bytes[at] !== 0x4f || bytes[at + 1] !== 0x67 || bytes[at + 2] !== 0x67 || bytes[at + 3] !== 0x53) break;
    const segments = bytes[at + 26];
    if (at + 27 + segments > bytes.length) break;
    let bodyAt = at + 27 + segments;
    for (let s = 0; s < segments; s++) {
      const len = bytes[at + 27 + s];
      if (bodyAt + len > bytes.length) break;
      packetChunks.push(bytes.subarray(bodyAt, bodyAt + len));
      bodyAt += len;
      if (len < 255) {
        seen += 1;
        if (seen === 2) {
          const total = packetChunks.reduce((sum, c) => sum + c.length, 0);
          const packet = new Uint8Array(total);
          let pos = 0;
          for (const c of packetChunks) {
            packet.set(c, pos);
            pos += c.length;
          }
          const head7 = latin1.decode(packet.subarray(0, 7));
          const head8 = latin1.decode(packet.subarray(0, 8));
          if (packet[0] === 0x03 && head7.slice(1) === "vorbis") parseVorbisComments(packet.subarray(7), tags);
          else if (head8 === "OpusTags") parseVorbisComments(packet.subarray(8), tags);
          return tags;
        }
        packetChunks = [];
      }
    }
    at = bodyAt;
  }
  return tags;
}

function findMp4Box(bytes: Uint8Array, start: number, end: number, want: string): [number, number] | null {
  let at = start;
  while (at + 8 <= end) {
    let size = bigEndian(bytes, at, 4);
    const kind = latin1.decode(bytes.subarray(at + 4, at + 8));
    let header = 8;
    if (size === 1 && at + 16 <= end) {
      size = bigEndian(bytes, at + 8, 8);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) break;
    if (kind === want) return [at + header, at + size];
    at += size;
  }
  return null;
}

function parseMp4(bytes: Uint8Array): FileTags {
  const tags: FileTags = {};
  const moov = findMp4Box(bytes, 0, bytes.length, "moov");
  if (!moov) return tags;
  const udta = findMp4Box(bytes, moov[0], moov[1], "udta");
  if (!udta) return tags;
  const meta = findMp4Box(bytes, udta[0], udta[1], "meta");
  if (!meta) return tags;
  // Standard ISO 14496-12 `meta` box has 4 version/flag bytes before child boxes.
  const metaBody = findMp4Box(bytes, meta[0] + 4, meta[1], "ilst") ?? findMp4Box(bytes, meta[0], meta[1], "ilst");
  if (!metaBody) return tags;
  let at = metaBody[0];
  while (at + 8 <= metaBody[1]) {
    const size = bigEndian(bytes, at, 4);
    const kind = latin1.decode(bytes.subarray(at + 4, at + 8));
    if (size < 8 || at + size > metaBody[1]) break;
    const dataBox = findMp4Box(bytes, at + 8, at + size, "data");
    if (dataBox && dataBox[0] + 8 <= dataBox[1]) {
      const typeFlag = bigEndian(bytes, dataBox[0], 4);
      const payload = bytes.subarray(dataBox[0] + 8, dataBox[1]);
      if (typeFlag === 1) {
        const text = utf8.decode(payload).trim();
        if (kind === "\xa9nam") setField(tags, "title", text);
        else if (kind === "\xa9ART") setField(tags, "artist", text);
        else if (kind === "\xa9alb") setField(tags, "album", text);
        else if (kind === "aART") setField(tags, "album_artist", text);
        else if (kind === "\xa9gen") setField(tags, "genre", text);
        else if (kind === "\xa9day") setField(tags, "year", text);
        else if (kind === "\xa9lyr") setField(tags, "lyrics", text);
      } else if (kind === "trkn" && payload.length >= 4) {
        const n = bigEndian(payload, 2, 2);
        if (n > 0) tags.track_number = n;
      } else if (kind === "covr" && !tags.picture && payload.length > 8) {
        const mime =
          typeFlag === 14 || (payload[0] === 0x89 && payload[1] === 0x50)
            ? "image/png"
            : typeFlag === 13 || (payload[0] === 0xff && payload[1] === 0xd8)
              ? "image/jpeg"
              : "";
        if (mime) tags.picture = { mime, data: payload };
      }
    }
    at += size;
  }
  return tags;
}

/** Song details from the start of a file (as much of it as `tagLength` asked for). */
export function readTags(bytes: Uint8Array): FileTags {
  try {
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return parseId3(bytes);
    if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return parseFlac(bytes);
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return parseOgg(bytes);
    if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return parseMp4(bytes);
  } catch {
    // damaged tags: fall back to the file name
  }
  return {};
}

/** "Artist/Album/03 - Song.mp3" (relative to the drive) as details, for files without tags. */
export function fromFileName(relativePath: string): FileTags {
  const parts = relativePath.split("/").filter(Boolean);
  const file = parts[parts.length - 1] ?? "";
  const stem = file.replace(/\.[^.]+$/, "");
  const match = /^(\d{1,3})(?:\s*[-.)_]\s*|\s+)(.+)$/.exec(stem);
  return {
    title: (match ? match[2] : stem).trim() || file,
    track_number: match ? Number(match[1]) : undefined,
    album: parts.length >= 2 ? parts[parts.length - 2] : undefined,
    artist: parts.length >= 3 ? parts[parts.length - 3] : undefined,
  };
}
