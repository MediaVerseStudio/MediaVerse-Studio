// Shared CD ripping defaults kept in step between Settings > Rip and the Rip a CD page.

import { readSaved, writeSaved } from "./jellyfin-desktop";

export type RipPrefs = {
  mp3: boolean;
  mp3Quality: "v0" | "cbr320";
  keepWav: boolean;
};

const STORE = "mediaverse.desktop.rip-prefs";
export const RIP_PREFS_EVENT = "mediaverse-rip-prefs";

export function loadRipPrefs(): RipPrefs {
  const saved = readSaved<Partial<RipPrefs> | null>(STORE, null);
  return {
    mp3: typeof saved?.mp3 === "boolean" ? saved.mp3 : true,
    mp3Quality: saved?.mp3Quality === "cbr320" ? "cbr320" : "v0",
    keepWav: typeof saved?.keepWav === "boolean" ? saved.keepWav : false,
  };
}

export function saveRipPrefs(next: RipPrefs): void {
  writeSaved(STORE, next);
  window.dispatchEvent(new CustomEvent(RIP_PREFS_EVENT, { detail: next }));
}
