// The work behind Review > Lyrics > Times on blank lines (owner, 2026-11-28; D224): the library is cleaned a few songs at a time, so the page can show how far
// it is and stop between requests. Nothing here touches the page.

export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
export type Cleaned = {
  /** Songs gone through, songs changed and blank-line times removed. */
  done: number;
  songs: number;
  lines: number;
  /** Songs that have such times but were left as they are, and songs that could not be read or written. */
  left: { path: string; reason: string }[];
  failed: { path: string; reason: string }[];
  stopped: boolean;
  /** Why the whole run ended early. */
  error: string;
};

/** How many songs one request holds. */
export const AT_ONCE = 10;

/** Removes the times from the blank lines of these songs. `run` is the batch id; `before` lets the player let go of the files. */
export async function removeBlankTimes(invoke: Invoke, paths: string[], run: string, before: (paths: string[]) => void, progress: (now: Cleaned) => void, stop: () => boolean): Promise<Cleaned> {
  const result: Cleaned = { done: 0, songs: 0, lines: 0, left: [], failed: [], stopped: false, error: "" };
  for (let start = 0; start < paths.length; start += AT_ONCE) {
    if (stop()) {
      result.stopped = true;
      break;
    }
    const part = paths.slice(start, start + AT_ONCE);
    try {
      before(part);
      const reply = await invoke<{ results: { path: string; removed: number; left?: string; error?: string }[] }>("blank_timing_remove", { paths: part, batch: run });
      for (const song of reply.results) {
        if (song.error) result.failed.push({ path: song.path, reason: song.error });
        else if (song.left) result.left.push({ path: song.path, reason: song.left });
        else if (song.removed > 0) {
          result.songs += 1;
          result.lines += song.removed;
        }
      }
    } catch (error) {
      result.error = (error as { message?: string })?.message ?? String(error);
      break;
    }
    result.done += part.length;
    progress(result);
  }
  return result;
}
