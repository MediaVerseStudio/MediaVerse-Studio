// Review > Lyrics > Tidy up · Times on blank lines (owner, 2026-11-28; D224): one button that removes, across the library, the times that lyrics give blank
// lines. The state lives outside the box, so leaving the page does not lose a run. Text is set with textContent only.

import { type Cleaned, removeBlankTimes } from "./blank-timing";
import { invoke } from "./desktop-bridge";
import { el } from "./dom";

export type BlankTimingDeps = {
  /** Every MP3 of the music folder. */
  songs: () => string[];
  beforeEdit: (paths: string[]) => void;
  finished: () => void;
};

const state = { running: false, stop: false, done: 0, total: 0, changed: 0, note: "" };
let redraw: () => void = () => undefined;

const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/** What to say when a run has ended. */
function outcome(result: Cleaned): string {
  const parts = [result.songs ? `Removed the times from ${plural(result.lines, "blank line")} in ${plural(result.songs, "song")}.` : "No times on blank lines were removed."];
  for (const [list, what] of [[result.left, "left as they are"], [result.failed, "could not be changed"]] as const) {
    const first = list[0];
    if (first) parts.push(`${plural(list.length, "song")} ${what} (first: ${fileName(first.path)}: ${first.reason}).`);
  }
  if (result.error) parts.push(`It stopped: ${result.error}`);
  else if (result.stopped) parts.push("Stopped. Run it again to do the rest.");
  else parts.unshift("Done.");
  return parts.join(" ");
}

export function blankTimingBox(deps: BlankTimingDeps): HTMLElement {
  const box = el("div", "lyrics-step blank-timing-box");
  redraw = () => {
    if (box.isConnected) draw();
  };

  async function start(): Promise<void> {
    if (state.running) return;
    const songs = deps.songs();
    if (!songs.length) {
      state.note = "There are no MP3 songs of your music folder to work on.";
      redraw();
      return;
    }
    if (!window.confirm(`Remove the times from blank lines in ${plural(songs.length, "song")}?\n\nSongs that have them are rewritten. The words, verse breaks and sound are not changed.`)) return;
    Object.assign(state, { running: true, stop: false, done: 0, total: songs.length, changed: 0, note: "" });
    redraw();
    const result = await removeBlankTimes(invoke, songs, `blank-${Date.now()}`, deps.beforeEdit, (now) => {
      Object.assign(state, { done: now.done, changed: now.songs });
      redraw();
    }, () => state.stop);
    state.running = false;
    state.note = outcome(result);
    deps.finished();
    redraw();
  }

  function draw(): void {
    const rows: HTMLElement[] = [el("strong", undefined, "Tidy up · Times on blank lines"), el("p", "field-hint", "Blank lines separate verses and need no time. This removes the times that older or downloaded lyrics gave them, in the whole library; the words and verse breaks stay.")];
    const controls = el("div", "lyrics-step-controls");
    const button = el("button", state.running ? "secondary" : undefined, state.running ? "Stop" : "Remove times from blank lines");
    button.type = "button";
    button.disabled = state.running && state.stop;
    button.addEventListener("click", () => {
      if (!state.running) void start();
      else {
        state.stop = true;
        redraw();
      }
    });
    controls.append(button);
    if (state.running) controls.append(el("span", undefined, `${state.done.toLocaleString()} of ${plural(state.total, "song")} · cleaned ${state.changed.toLocaleString()}${state.stop ? " · stopping…" : ""}`));
    rows.push(controls);
    if (state.note) rows.push(el("p", undefined, state.note));
    box.replaceChildren(...rows);
  }
  draw();
  return box;
}
