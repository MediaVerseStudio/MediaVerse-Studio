// The work behind Review > Lyrics > Times on blank lines (owner, 2026-11-28; D224): the library is checked, changed and put back a few songs at a time, so the
// page can show how far it is and stop between requests. Nothing here touches the page.

export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
export type Found = { path: string; blanks: number };
export type Problem = { path: string; error: string };
export type CheckResult = { songs: Found[]; left: { path: string; reason: string }[]; unreadable: Problem[]; checked: number; stopped: boolean; error: string };
export type RemoveResult = { done: string[]; lines: number; failed: Problem[]; stopped: boolean; error: string };
export type Run = { run: string; at: number; songs: number; batches: { batch: string; paths: string[] }[] };
export type UndoResult = { songs: number; problems: Problem[]; stopped: boolean; error: string };

/** How many songs one request holds. */
export const CHECK_AT_ONCE = 50;
export const REMOVE_AT_ONCE = 10;
/** How many songs "try a few first" changes. */
export const TRIAL = 20;

const parts = <T>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const why = (error: unknown): string => (error as { message?: string })?.message ?? String(error);

/** Which of these songs have timed blank lines. Reads only. */
export async function checkSongs(invoke: Invoke, paths: string[], progress: (done: number, found: number) => void, stop: () => boolean): Promise<CheckResult> {
  const result: CheckResult = { songs: [], left: [], unreadable: [], checked: 0, stopped: false, error: "" };
  for (const part of parts(paths, CHECK_AT_ONCE)) {
    if (stop()) {
      result.stopped = true;
      break;
    }
    try {
      const reply = await invoke<Pick<CheckResult, "songs" | "left" | "unreadable">>("blank_timing_check", { paths: part });
      result.songs.push(...reply.songs);
      result.left.push(...reply.left);
      result.unreadable.push(...reply.unreadable);
    } catch (error) {
      result.error = why(error);
      break;
    }
    result.checked += part.length;
    progress(result.checked, result.songs.length);
  }
  return result;
}

/** Removes the times from the blank lines of these songs. `run` names the run for Undo; `before` lets the player let go of the files. */
export async function removeBlanks(invoke: Invoke, paths: string[], run: string, before: (paths: string[]) => void, progress: (done: number) => void, stop: () => boolean): Promise<RemoveResult> {
  const result: RemoveResult = { done: [], lines: 0, failed: [], stopped: false, error: "" };
  let handled = 0;
  for (const [n, part] of parts(paths, REMOVE_AT_ONCE).entries()) {
    if (stop()) {
      result.stopped = true;
      break;
    }
    try {
      before(part);
      const reply = await invoke<{ results: { path: string; ok: boolean; removed: number; error?: string }[] }>("blank_timing_remove", { paths: part, batch: `${run}-${String(n + 1).padStart(4, "0")}` });
      for (const song of reply.results) {
        if (!song.ok) result.failed.push({ path: song.path, error: song.error ?? "it failed" });
        else {
          result.done.push(song.path);
          result.lines += song.removed;
        }
      }
    } catch (error) {
      result.error = why(error);
      break;
    }
    handled += part.length;
    progress(handled);
  }
  return result;
}

/** Puts back the timing a run replaced, batch by batch; stopping leaves the rest of the run undoable. */
export async function undoRun(invoke: Invoke, run: Run, before: (paths: string[]) => void, progress: (done: number) => void, stop: () => boolean): Promise<UndoResult> {
  const result: UndoResult = { songs: 0, problems: [], stopped: false, error: "" };
  let handled = 0;
  for (const batch of run.batches) {
    if (stop()) {
      result.stopped = true;
      break;
    }
    try {
      before(batch.paths);
      const reply = await invoke<{ songs: number; problems: { path: string; message: string }[] }>("undo_picture_batch", { batch: batch.batch });
      result.songs += reply.songs;
      result.problems.push(...reply.problems.map((p) => ({ path: p.path, error: p.message })));
    } catch (error) {
      result.error = why(error);
      break;
    }
    handled += batch.paths.length;
    progress(handled);
  }
  return result;
}

/** "3 songs: their verse breaks are only in the timing", one entry for each reason. */
export function reasons(left: { reason: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const song of left) counts.set(song.reason, (counts.get(song.reason) ?? 0) + 1);
  return [...counts].map(([reason, n]) => `${n.toLocaleString()} song${n === 1 ? "" : "s"}: ${reason}`);
}
