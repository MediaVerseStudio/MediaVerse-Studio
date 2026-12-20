// "Is a newer version out?" for the phone app and the TV app (D238); the desktop program has its own in electron/update-check.js. Once a week the app reads the public
// list of this project's releases on GitHub. Nothing is downloaded or installed. Only what the copy in hand can be updated to is told about: a copy from Google Play
// or the Samsung store must not be told of a version its store does not have yet, so a release counts for a store once the small file named below is attached to it
// (docs/release-checklist.md). The addresses in the answer are never used.

import type { UpdateAnswer } from "./desktop-bridge";
import { type UpdateMemory, due, readMemory, toShow, withAnswer } from "./update-notice-logic.ts";

/** Where this copy came from, and so where its next version will be. */
export type Channel = "apk" | "google-play" | "samsung-tv";

const RELEASES = "https://api.github.com/repos/MediaVerseStudio/MediaVerse-Studio/releases?per_page=30";
const TIMEOUT_MS = 15_000;
const KEY = "mediaverse.update-check.v1";
const FIRST_LOOK_MS = 30_000;
const LOOK_AGAIN_MS = 60 * 60 * 1000;

const SIGNS: Record<Channel, RegExp> = {
  apk: /\.apk$/i,
  "google-play": /^live-on-google-play\.txt$/i,
  "samsung-tv": /^live-on-samsung-tv\.txt$/i,
};
export const PAGES: Record<Channel, string> = {
  apk: "https://mediaverse.studio/download.html",
  "google-play": "https://play.google.com/store/apps/details?id=studio.mediaverse.app",
  "samsung-tv": "",
};

/** The package that installed an Android copy, as a channel: only Google Play updates what it installed itself. */
export const channelOf = (installer: string | null | undefined): Channel => (installer === "com.android.vending" ? "google-play" : "apk");

function versionOf(text: unknown): number[] | null {
  const match = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?![\d.])/.exec(String(text ?? ""));
  return match ? match.slice(1).map(Number) : null;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** The newest version this channel has, as "0.9.6", or null. GitHub's "pre-release" mark is not looked at: every version so far carries it. */
export function newestFor(releases: unknown, channel: Channel): string | null {
  if (!Array.isArray(releases)) return null;
  let newest: number[] | null = null;
  for (const release of releases as { draft?: unknown; tag_name?: unknown; assets?: unknown }[]) {
    if (!release || release.draft === true || !Array.isArray(release.assets)) continue;
    const version = versionOf(release.tag_name);
    const here = (release.assets as { name?: unknown; state?: unknown }[]).some((a) => a?.state !== "starter" && SIGNS[channel].test(String(a?.name ?? "")));
    if (version && here && (!newest || compare(version, newest) > 0)) newest = version;
  }
  return newest && newest.join(".");
}

/** Never throws: no answer is "unknown". A list without any version for this channel means there is nothing newer. */
export async function checkRelease(current: string, channel: Channel, get: typeof fetch = (...args) => fetch(...args)): Promise<UpdateAnswer> {
  const page = PAGES[channel];
  const unknown: UpdateAnswer = { state: "unknown", version: null, page };
  const mine = versionOf(current);
  if (!mine) return unknown;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const reply = await get(RELEASES, { headers: { Accept: "application/vnd.github+json" }, credentials: "omit", cache: "no-store", signal: stop.signal });
    if (!reply.ok) return unknown;
    const list: unknown = await reply.json();
    if (!Array.isArray(list)) return unknown;
    const version = newestFor(list, channel);
    const newer = version !== null && compare(versionOf(version)!, mine) > 0;
    return { state: newer ? "newer" : "current", version: newer ? version : mine.join("."), page };
  } catch {
    return unknown;
  } finally {
    clearTimeout(timer);
  }
}

export type UpdateWatch = {
  /** The newer version to tell about, or null (none, put away, or switched off). */
  newer(): string | null;
  on(): boolean;
  setOn(on: boolean): void;
  /** Puts the notice away for this version. */
  skip(): void;
  /** Looks now, because the person asked: a version put away earlier is told about again. */
  check(): Promise<UpdateAnswer>;
};

/** Looks once a week by itself; `changed` is called when there is something else to show. */
export function watchUpdates(current: string, channel: Channel, changed: () => void): UpdateWatch {
  const load = (): UpdateMemory => {
    try {
      return readMemory(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    } catch {
      return readMemory(null);
    }
  };
  let memory = load();
  const keep = (next: UpdateMemory): void => {
    memory = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // kept until the app closes
    }
    changed();
  };
  const look = async (): Promise<void> => {
    if (!due(memory, current, Date.now())) return;
    const answer = await checkRelease(current, channel);
    if (answer.state !== "unknown") keep(withAnswer(memory, answer, current, Date.now()));
  };
  setTimeout(() => void look(), FIRST_LOOK_MS);
  setInterval(() => void look(), LOOK_AGAIN_MS);
  if (toShow(memory, current)) setTimeout(changed, 0);
  return {
    newer: () => toShow(memory, current),
    on: () => memory.on,
    setOn: (on) => keep({ ...memory, on }),
    skip: () => keep({ ...memory, dismissed: memory.found }),
    async check() {
      const answer = await checkRelease(current, channel);
      if (answer.state !== "unknown") keep({ ...withAnswer(memory, answer, current, Date.now()), dismissed: null });
      return answer;
    },
  };
}
