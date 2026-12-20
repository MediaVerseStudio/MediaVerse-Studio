// The Auto-DJ (issue #10): when the last song in the queue starts, a few songs that fit what has been playing are added to the end, so the music carries on. Off
// by default. What fits is told by the sound (the library scan measures it: apps/sidecar/src/sound_profile.rs) together with the genre, artist and decade. Only
// songs of the library are used, never the one just played or anything already queued or lately played, and not the same band twice in a row.

import { invoke } from "./desktop-bridge";
import type { LibrarySong } from "./library-format";
import type { Player } from "./player";
import type { PlayableTrack } from "./play-queue";
import { pickForAutoDj } from "./smart-playlists";

const KEY = "mediaverse.auto-dj.v1";
const HOW_MANY = 6;
const REMEMBER = 80;
/** How many of the songs that sound most alike are looked at. */
const ALIKE = 300;
/** The sound is asked for, but the music does not wait long for it. */
const PATIENCE_MS = 4000;

export const autoDjOn = (): boolean => {
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
};

export function setAutoDj(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // kept until the window closes
  }
}

/** The songs that sound most like this one, nearest first; none when the library has not been measured (or is a server's). */
async function soundsLike(uri: string): Promise<string[]> {
  const asked = invoke<{ songs?: unknown }>("similar_songs", { path: uri, count: ALIKE }).then(
    (reply) => (Array.isArray(reply?.songs) ? reply.songs.filter((s): s is string => typeof s === "string") : []),
    () => [],
  );
  return Promise.race([asked, new Promise<string[]>((resolve) => window.setTimeout(() => resolve([]), PATIENCE_MS))]);
}

export function initAutoDj(player: Player, library: () => LibrarySong[]): void {
  const recent: string[] = [];
  let extendedAt = "";
  let request = 0;
  /** The songs added here, and the queue as it was last seen: taking one of them out must not bring in more. */
  const added = new WeakSet<PlayableTrack>();
  let seen: PlayableTrack[] = [];
  const carryOn = (): void => {
    if (!autoDjOn()) return;
    const view = player.view();
    const current = view.tracks[view.current];
    if (!current) return;
    if (recent[recent.length - 1] !== current.source_uri) {
      recent.push(current.source_uri);
      if (recent.length > REMEMBER) recent.shift();
    }
    const left = seen.filter((t) => !view.tracks.includes(t));
    const takenOut = left.length === 1 && view.tracks.length === seen.length - 1 && added.has(left[0]!);
    seen = view.tracks;
    if (takenOut && view.current === view.tracks.length - 1) extendedAt = current.source_uri;
    if (view.current < view.tracks.length - 1) {
      extendedAt = "";
      return;
    }
    const repeating = document.querySelector("#player-repeat")?.classList.contains("is-on") === true;
    if (repeating || extendedAt === current.source_uri) return;
    const songs = library();
    const now = songs.find((s) => s.source_uri === current.source_uri);
    if (!now) return;
    extendedAt = current.source_uri;
    const mine = ++request;
    void soundsLike(now.source_uri).then((alike) => {
      if (mine !== request) return;
      // Something else may have been chosen, or added, or Repeat toggled on while the sound was looked up.
      const later = player.view();
      const repeatNow = document.querySelector("#player-repeat")?.classList.contains("is-on") === true;
      if (!autoDjOn() || repeatNow || later.current < later.tracks.length - 1 || later.tracks[later.current]?.source_uri !== now.source_uri) {
        extendedAt = "";
        return;
      }
      const avoid = new Set([...recent, ...later.tracks.map((t) => t.source_uri)]);
      const picks = pickForAutoDj(now, songs, avoid, HOW_MANY, Math.random, alike).map((s) => ({ title: s.title, artist: s.artist, album: s.album, source_uri: s.source_uri }));
      for (const pick of picks) added.add(pick);
      if (picks.length) player.enqueue(picks, "end");
      else extendedAt = "";
    });
  };
  player.onChange(carryOn);
  player.signal.addEventListener("play", carryOn); // the queue of last time, brought back on its last song
}
