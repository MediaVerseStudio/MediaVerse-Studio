// Pure logic for showing lyrics while a song plays. No DOM, so it is unit tested.

export type LyricLine = { ms: number; text: string };

export type TrackLyrics = {
  plain: string | null;
  synced: boolean;
  lines: LyricLine[];
  source: "tag" | "lrc_file" | "server" | null;
};

/** Index of the line being sung at `ms` (the last line that has started), or -1 before the first line. */
export function currentLine(lines: LyricLine[], ms: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].ms <= ms) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** Lines in time order (the sidecar already sorts them; this guards against any other source). */
export function sortedLines(lines: LyricLine[]): LyricLine[] {
  return [...lines].sort((a, b) => a.ms - b.ms);
}

/** A time-stamped line as it is shown while a song plays; `gap`: a verse break comes before it. */
export type ShownLine = LyricLine & { gap?: boolean };

const lineKey = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || text.trim();

/**
 * For each of `texts` (lines of words, in order): whether the plain words have a blank line before it. Lines are matched in order, looking a few ahead, so a label
 * or a line one copy lacks does not lose the place.
 */
export function versesBefore(texts: string[], plain: string | null | undefined): boolean[] {
  const source: { key: string; gap: boolean }[] = [];
  let gap = false;
  for (const line of plainLines(plain ?? "")) {
    if (line.trim() === "") gap = true;
    else {
      source.push({ key: lineKey(line), gap });
      gap = false;
    }
  }
  let next = 0;
  return texts.map((text, n) => {
    const key = lineKey(text);
    for (let i = next; i < Math.min(source.length, next + 8); i += 1) {
      if (source[i]!.key !== key) continue;
      const found = n > 0 && source.slice(next, i + 1).some((line) => line.gap);
      next = i + 1;
      return found;
    }
    return false;
  });
}

/**
 * The lines a player shows for time-stamped lyrics: only lines of words (and music notes and the like), in time order. A blank line separates verses: it is
 * shown as space before the next line and is never highlighted (owner, 2026-11-28). The breaks come from blank timed lines and from the plain words.
 */
export function shownLines(lines: ShownLine[], plain?: string | null): ShownLine[] {
  const sung: ShownLine[] = [];
  let blank = false;
  for (const line of sortedLines(lines) as ShownLine[]) {
    if (line.text.trim() === "") blank = true;
    else {
      sung.push({ ...line, gap: sung.length > 0 && (blank || line.gap === true) });
      blank = false;
    }
  }
  const breaks = versesBefore(sung.map((line) => line.text), plain);
  return sung.map((line, i) => ({ ...line, gap: line.gap === true || breaks[i] === true }));
}

/** Plain lyrics split into display lines, keeping blank lines between verses. */
export function plainLines(plain: string): string[] {
  return plain.replace(/\r\n?/g, "\n").split("\n");
}

const LRC_TAG = /^\[([a-z]{1,8}):([^\]]*)\]$/i;
const LRC_OFFSET = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const LRC_TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const LRC_WORD_TIME = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

/** Removes Enhanced LRC inline word timestamps (`<mm:ss.xx>`) while keeping non-timestamp angle brackets like `<spoken>` or `<3>`. */
export function stripEnhancedWordTimings(text: string): string {
  return text.replace(LRC_WORD_TIME, "").replace(/[ \t]{2,}/g, " ").trim();
}

/** Reads an `[offset:+/-ms]` header tag anywhere in an `.lrc` document (positive shifts lyrics earlier). */
export function parseLrcOffset(raw: string): number {
  const clean = raw.replace(/^\uFEFF/, "");
  for (const row of plainLines(clean)) {
    const match = LRC_OFFSET.exec(row.trim());
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) return value;
    }
  }
  return 0;
}

/** Parses `.lrc` (timed `[mm:ss.xx]` or plain) text into a `TrackLyrics` object. */
export function parseLrc(raw: string, source: TrackLyrics["source"] = "lrc_file"): TrackLyrics {
  const clean = raw.replace(/^\uFEFF/, "");
  const offset = parseLrcOffset(clean);
  const timed: LyricLine[] = [];
  const plainOut: string[] = [];
  let sawTimestamp = false;
  for (const row of plainLines(clean)) {
    const trimmed = row.trim();
    if (!trimmed) {
      if (sawTimestamp) timed.push({ ms: timed[timed.length - 1]!.ms, text: "" });
      plainOut.push("");
      continue;
    }
    if (LRC_TAG.test(trimmed)) continue;
    LRC_TIME.lastIndex = 0;
    const times: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = LRC_TIME.exec(row))) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const frac = match[3] ? Number(match[3].padEnd(3, "0").slice(0, 3)) : 0;
      times.push(Math.max(0, minutes * 60_000 + seconds * 1_000 + frac - offset));
    }
    const text = stripEnhancedWordTimings(row.replace(LRC_TIME, ""));
    if (times.length) {
      sawTimestamp = true;
      for (const ms of times) timed.push({ ms, text });
      if (text) plainOut.push(text);
    } else {
      plainOut.push(trimmed);
    }
  }
  const cleanPlain = plainOut.join("\n").trim();
  const lines = shownLines(timed, cleanPlain || null);
  if (lines.length) {
    return {
      plain: cleanPlain || lines.map((line) => line.text).join("\n"),
      synced: true,
      lines,
      source,
    };
  }
  return {
    plain: cleanPlain || null,
    synced: false,
    lines: [],
    source: cleanPlain ? source : null,
  };
}

export function sourceLabel(source: TrackLyrics["source"]): string {
  return source === "tag" ? "From the song's tags" : source === "lrc_file" ? "From a .lrc file next to the song" : source === "server" ? "From the Jellyfin server" : "";
}

/** The note shown when there are no lyrics and the Jellyfin server alone is the library (lyrics cannot be added from here). */
export const NO_LYRICS_SERVER = "The Jellyfin server has no lyrics for this song. With your music in a folder (or the server's shared folder), this program can add them.";

/** The note shown when there are no lyrics. */
export const NO_LYRICS = "No lyrics are saved for this song yet. Add them with Lyrics… (right-click the song in the library).";
