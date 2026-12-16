// A progress bar for work that takes a while (reading a whole library, moving files): a bar, the words of progress-text.ts, and a clock that keeps
// running even between updates, so it is clear the program is still working. All text is set with textContent.

import { el } from "./dom";
import { describeProgress } from "./progress-text";

export type ProgressBar = {
  element: HTMLElement;
  /** `total` 0 means unknown (discovery phase): `done` > 0 shows a running found count with an animated indeterminate bar. */
  set: (done: number, total: number, nextLabel?: string) => void;
  /** Stops the clock; the bar stays on screen until it is removed. */
  stop: () => void;
};

export function createProgress(initialLabel: string): ProgressBar {
  const box = el("div", "progress-bar is-indeterminate");
  const bar = el("progress");
  bar.max = 1;
  const text = el("p", "field-hint");
  box.append(bar, text);
  const started = Date.now();
  let label = initialLabel;
  let done = 0;
  let total = 0;
  const paint = (): void => {
    if (total > 0) {
      box.classList.remove("is-indeterminate");
      bar.max = total;
      bar.value = done;
    } else {
      box.classList.add("is-indeterminate");
      bar.removeAttribute("value"); // no value: an indeterminate bar
    }
    text.textContent = describeProgress(label, done, total, Date.now() - started);
  };
  const timer = window.setInterval(paint, 1000);
  paint();
  return {
    element: box,
    set(nextDone, nextTotal, nextLabel) {
      done = nextDone;
      total = nextTotal;
      if (nextLabel !== undefined) label = nextLabel;
      paint();
    },
    stop() {
      window.clearInterval(timer);
    },
  };
}

/** The counts in a `job-progress` event, whichever names the job used. */
export function progressCounts(payload: { done?: number; total?: number; tracks_done?: number; tracks_total?: number; found?: number; phase?: string }): { done: number; total: number; phase?: string } {
  const total = payload.tracks_total ?? payload.total ?? 0;
  const done = total > 0 ? (payload.tracks_done ?? payload.done ?? 0) : (payload.found ?? payload.tracks_done ?? payload.done ?? 0);
  return { done, total, phase: payload.phase };
}
