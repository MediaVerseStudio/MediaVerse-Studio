// Review > Lyrics > Tidy up · Times on blank lines (owner, 2026-11-28; D224). Checks the library for time-stamped lyrics that give blank lines a time, then
// removes those times, a few songs first or all of them, with Undo. The state lives outside the box, so leaving the page does not lose a run. Text is set
// with textContent only.

import { type CheckResult, type Run, TRIAL, checkSongs, reasons, removeBlanks, undoRun } from "./blank-timing";
import { invoke } from "./desktop-bridge";
import { el } from "./dom";
import { type InfoBlock, infoButton } from "./info-popup";

export type BlankTimingDeps = {
  /** Every MP3 of the music folder. */
  songs: () => string[];
  beforeEdit: (paths: string[]) => void;
  finished: () => void;
};

const TITLE = "Tidy up · Times on blank lines";

const INFO: InfoBlock[] = [
  {
    heading: "What it is for",
    paragraphs: [
      "A blank line in lyrics separates verses. MediaVerse never times or highlights one, but lyrics saved earlier or by other programs may give blank lines a time, and other players then jump to an empty line.",
    ],
  },
  {
    heading: "What changes",
    items: [
      "Only the time-stamped lyrics of a song are rewritten, without the blank lines. Lines with words, music notes or \"Instrumental\" keep their times.",
      "The words and their verse breaks, the other tags and the sound are not touched.",
      "A song is left as it is when its verse breaks exist only in the timing, so removing them would lose them.",
      "Checking only reads. Removing writes into the song files; the old timing is kept on this computer, and Undo puts it back.",
    ],
  },
];

const state = {
  busy: "" as "" | "checking" | "removing" | "undoing",
  stop: false,
  done: 0,
  total: 0,
  found: 0,
  check: null as CheckResult | null,
  runs: null as Run[] | null,
  note: "",
};
let redraw: () => void = () => undefined;

const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

export function blankTimingBox(deps: BlankTimingDeps): HTMLElement {
  const box = el("div", "lyrics-step blank-timing-box");
  redraw = () => {
    if (box.isConnected) draw();
  };

  const loadRuns = async (): Promise<void> => {
    try {
      state.runs = (await invoke<{ runs: Run[] }>("blank_timing_runs", {})).runs;
    } catch {
      state.runs = [];
    }
    redraw();
  };

  function begin(busy: "checking" | "removing" | "undoing", total: number): void {
    Object.assign(state, { busy, stop: false, done: 0, total, found: 0, note: "" });
    redraw();
  }

  async function check(): Promise<void> {
    if (state.busy) return;
    const songs = deps.songs();
    if (!songs.length) {
      state.note = "There are no MP3 songs of your music folder to check.";
      redraw();
      return;
    }
    state.check = null;
    begin("checking", songs.length);
    state.check = await checkSongs(invoke, songs, (done, found) => {
      Object.assign(state, { done, found });
      redraw();
    }, () => state.stop);
    const { error, stopped, checked } = state.check;
    state.note = error ? `The check stopped: ${error}` : stopped ? `Stopped after ${plural(checked, "song")}; the rest were not checked.` : "";
    state.busy = "";
    redraw();
  }

  async function remove(most: number): Promise<void> {
    if (state.busy || !state.check) return;
    const paths = state.check.songs.slice(0, most).map((s) => s.path);
    if (!paths.length) return;
    if (!window.confirm(`Remove the times from the blank lines of ${plural(paths.length, "song")}?\n\nThe song files are rewritten. The words and the sound are not changed, and Undo puts the old timing back.`)) return;
    begin("removing", paths.length);
    const result = await removeBlanks(invoke, paths, `blank-${Date.now()}`, deps.beforeEdit, (done) => {
      state.done = done;
      redraw();
    }, () => state.stop);
    const changed = new Set(result.done);
    state.check = { ...state.check, songs: state.check.songs.filter((s) => !changed.has(s.path)) };
    const first = result.failed[0];
    state.note = [
      `Removed the times from ${plural(result.lines, "blank line")} in ${plural(result.done.length, "song")}.`,
      first ? `${plural(result.failed.length, "song")} could not be changed (first: ${fileName(first.path)}: ${first.error}).` : "",
      result.error ? `It stopped: ${result.error}` : result.stopped ? "Stopped; what was done is kept (Undo takes it back)." : "",
    ].filter(Boolean).join(" ");
    state.busy = "";
    deps.finished();
    await loadRuns();
  }

  async function undo(run: Run): Promise<void> {
    if (state.busy) return;
    if (!window.confirm(`Put back the timing ${plural(run.songs, "song")} had before this run? Any change made to their timing since then is replaced. The words are not touched.`)) return;
    begin("undoing", run.songs);
    const result = await undoRun(invoke, run, deps.beforeEdit, (done) => {
      state.done = done;
      redraw();
    }, () => state.stop);
    const first = result.problems[0];
    state.note = [
      `${plural(result.songs, "song")} got back their earlier timing.`,
      first ? `${plural(result.problems.length, "song")} could not be put back (first: ${fileName(first.path)}: ${first.error}).` : "",
      result.error ? `It stopped: ${result.error}` : result.stopped ? "Stopped; the rest of the run can still be undone." : "",
    ].filter(Boolean).join(" ");
    state.check = null; // what was found before no longer holds
    state.busy = "";
    deps.finished();
    await loadRuns();
  }

  const press = (label: string, run: () => void, kind?: string): HTMLButtonElement => {
    const b = el("button", kind, label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
  };

  function draw(): void {
    const title = el("div", "lyrics-step-title");
    title.append(el("strong", undefined, TITLE), infoButton(TITLE, INFO));
    const rows: HTMLElement[] = [title, el("p", "field-hint", "Blank lines separate verses and need no time. This removes the times that older or downloaded lyrics gave them; the words and verse breaks stay.")];
    const controls = el("div", "lyrics-step-controls");
    if (state.busy) {
      const stop = press("Stop", () => {
        state.stop = true;
        redraw();
      }, "secondary");
      stop.disabled = state.stop;
      const doing = state.busy === "checking" ? "Checking" : state.busy === "removing" ? "Removing" : "Undoing";
      controls.append(stop, el("span", undefined, `${doing}: ${state.done.toLocaleString()} of ${plural(state.total, "song")}${state.busy === "checking" ? ` · with timed blank lines: ${state.found.toLocaleString()}` : ""}${state.stop ? " · stopping…" : ""}`));
      rows.push(controls);
    } else {
      controls.append(press(state.check ? "Check again" : "Check for timed blank lines", () => void check(), state.check ? "secondary" : undefined));
      const found = state.check;
      if (found) {
        const n = found.songs.length;
        rows.push(el("p", undefined, n ? `${plural(n, "song")} ${n === 1 ? "has" : "have"} times on blank lines.` : "No song here has times on blank lines that can be removed."));
        for (const line of reasons(found.left)) rows.push(el("p", "field-hint", `Left as they are, ${line}.`));
        const bad = found.unreadable[0];
        if (bad) rows.push(el("p", "field-hint", `${plural(found.unreadable.length, "song")} could not be read (first: ${fileName(bad.path)}: ${bad.error}).`));
        if (n > TRIAL) controls.append(press(`Try ${TRIAL} songs first`, () => void remove(TRIAL)));
        if (n) controls.append(press(`Remove from all ${plural(n, "song")}`, () => void remove(n), n > TRIAL ? "secondary" : undefined));
      }
      rows.push(controls);
    }
    if (state.note) rows.push(el("p", "field-hint", state.note));
    if (!state.busy) {
      for (const run of state.runs ?? []) {
        const row = el("div", "lyrics-step-controls");
        row.append(el("span", "field-hint", `Changed ${new Date(run.at).toLocaleString()}: ${plural(run.songs, "song")}`), press("Undo", () => void undo(run), "secondary"));
        rows.push(row);
      }
    }
    box.replaceChildren(...rows);
  }
  draw();
  void loadRuns();
  return box;
}
