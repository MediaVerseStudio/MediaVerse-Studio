// Settings > Tags & files (owner, 2026-11-04; PC only): convert non-MP3 songs to MP3, give every MP3 tag the same
// ID3 version (v2.3, or v2.4 when chosen under Advanced), and the advanced choice itself. Surveys and jobs run in the
// background across parallel workers so large libraries on network drives never stall other Settings tabs or falsely
// claim that no music folder is chosen.

import { invoke, listen } from "./desktop-bridge";
import { el } from "./dom";
import { onLinux } from "./system-name";
import { serverLibrary } from "./library-mode";

type ConvertSurvey = { files: number; kinds: Record<string, number>; originals: string };
type Id3Survey = { files: number; versions: Record<string, number>; to_change: number; target: string };
type CombinedSurveyResult = { stopped?: boolean; convert?: ConvertSurvey; id3?: Id3Survey };
type Problem = { path: string; message: string };
type JobResult = { stopped?: boolean; converted?: number; changed?: number; total?: number; problems?: Problem[]; originals?: string };
type Kind = "convert" | "id3" | "untagged";
type Running = { job: string; kind: Kind; done: number; total: number; current?: string };
type Scanning = { job: string | null; phase: "walk" | "id3"; done: number; total: number };

export function initTagTools(root: HTMLElement, onLibraryChanged: () => void): { refresh: (force?: boolean) => Promise<void> } {
  let convert: ConvertSurvey | null = null;
  let id3: Id3Survey | null = null;
  let v24 = false;
  let folderRoot: string | null = null;
  let lastScannedRoot: string | null = null;
  let lastScannedV24: boolean | null = null;
  let scanning: Scanning | null = null;
  let scanError: string | null = null;
  let running: Running | null = null;
  const reports: Partial<Record<Kind, { text: string; problems: Problem[] }>> = {};

  listen<{ job_id: string; kind?: string; phase?: string; done?: number; total?: number; current?: string }>("job-progress", (event) => {
    const p = event.payload;
    if (scanning?.job && p.job_id === scanning.job) {
      scanning.phase = p.phase === "id3" ? "id3" : "walk";
      scanning.done = p.done ?? scanning.done;
      scanning.total = p.total ?? scanning.total;
      render();
      return;
    }
    if (!running || p.job_id !== running.job) return;
    running.done = p.done ?? running.done;
    running.total = p.total ?? running.total;
    running.current = p.current;
    render();
  }).catch(() => undefined);

  listen<{ job_id: string; ok: boolean; result?: JobResult & CombinedSurveyResult; error?: { message: string } }>("job-finished", (event) => {
    const p = event.payload;
    if (scanning?.job && p.job_id === scanning.job) {
      scanning = null;
      if (!p.ok || !p.result) {
        scanError = p.error?.message ?? "Scanning your music folder failed.";
      } else if (p.result.stopped) {
        scanError = "Scan cancelled.";
      } else {
        convert = p.result.convert ?? null;
        id3 = p.result.id3 ?? null;
        lastScannedRoot = folderRoot;
        lastScannedV24 = v24;
        scanError = null;
      }
      render();
      return;
    }
    if (!running || p.job_id !== running.job) return;
    const kind = running.kind;
    running = null;
    const result = p.result;
    if (!p.ok || !result) {
      reports[kind] = { text: `Stopped: ${p.error?.message ?? "unknown error"}`, problems: [] };
    } else if (kind === "convert") {
      reports.convert = {
        text: `${result.stopped ? "Stopped. " : ""}Converted ${result.converted ?? 0} of ${result.total ?? 0} songs to MP3. The originals are in ${result.originals ?? "the originals folder"}.`,
        problems: result.problems ?? [],
      };
    } else if (kind === "untagged") {
      reports.untagged = { text: `${result.stopped ? "Stopped. " : ""}Gave ${result.changed ?? 0} of ${result.total ?? 0} songs a tag from their file and folder names. Fix tags can now look them up.`, problems: result.problems ?? [] };
    } else {
      reports.id3 = { text: `${result.stopped ? "Stopped. " : ""}Rewrote ${result.changed ?? 0} of ${result.total ?? 0} tags.`, problems: result.problems ?? [] };
    }
    onLibraryChanged();
    void refresh(true);
  }).catch(() => undefined);

  async function start(command: "convert_to_mp3" | "standardize_id3" | "tag_untagged", kind: Kind, total: number): Promise<void> {
    try {
      const { job_id } = await invoke<{ job_id: string }>(command);
      running = { job: job_id, kind, done: 0, total };
      delete reports[kind];
      render();
    } catch (error) {
      alert(`Could not start: ${(error as { message?: string }).message ?? String(error)}`);
    }
  }

  function report(kind: Kind): HTMLElement | null {
    const r = reports[kind];
    if (!r) return null;
    const box = el("div", r.problems.length ? "ft-report ft-report-warn" : "ft-report ft-report-good");
    box.append(el("p", undefined, r.text));
    if (r.problems.length) {
      const list = el("ul", "ft-problems");
      for (const p of r.problems.slice(0, 25)) list.append(el("li", undefined, `${p.path.split(/[\\/]/).pop()}: ${p.message}`));
      if (r.problems.length > 25) list.append(el("li", undefined, `…and ${r.problems.length - 25} more.`));
      box.append(list);
    }
    return box;
  }

  function progress(kind: Kind): HTMLElement | null {
    if (running?.kind !== kind) return null;
    const box = el("div", "ft-progress");
    box.append(el("div", "ft-progress-text", running.total ? `${running.done.toLocaleString()} of ${running.total.toLocaleString()}…` : "Starting…"));
    const bar = el("div", "ft-bar");
    const fill = el("div", "ft-bar-fill");
    fill.style.width = running.total ? `${Math.round((100 * running.done) / running.total)}%` : "0%";
    bar.append(fill);
    box.append(bar);
    if (running.current) box.append(el("div", "ft-progress-current", running.current));
    const stop = el("button", "secondary", "Stop");
    stop.type = "button";
    const job = running.job;
    stop.addEventListener("click", () => void invoke("cancel_job", { job_id: job }).catch(() => undefined));
    box.append(stop);
    return box;
  }

  function scanStatusBlock(): HTMLElement | null {
    if (serverLibrary()) {
      const box = el("div", "settings-block");
      box.append(
        el("h3", undefined, "Music folder required"),
        el("p", "field-hint", "You are currently using the Jellyfin server alone as your library. Switch to your music folder (or shared network drive) in Settings › Library to convert files and standardize ID3 tags."),
      );
      return box;
    }
    if (!folderRoot) return null;
    const box = el("div", "settings-block");
    box.append(el("p", "field-hint", `Music folder: ${folderRoot}`));
    if (scanning) {
      const wrap = el("div", "progress-bar");
      const label = el("p", "progress-label");
      const bar = el("progress");
      if (scanning.phase === "id3" && scanning.total > 0) {
        label.textContent = `Checking ID3 tag versions… ${scanning.done.toLocaleString()} of ${scanning.total.toLocaleString()} MP3s`;
        bar.max = scanning.total;
        bar.value = scanning.done;
      } else {
        wrap.classList.add("is-indeterminate");
        label.textContent = scanning.done > 0
          ? `Scanning music folder… ${scanning.done.toLocaleString()} audio files found`
          : "Scanning your music folder for audio files and ID3 tag versions…";
        bar.removeAttribute("value");
        bar.max = 100;
      }
      wrap.append(label, bar);
      box.append(wrap);
      if (scanning.job) {
        const job = scanning.job;
        const cancel = el("button", "secondary", "Cancel scan");
        cancel.type = "button";
        cancel.addEventListener("click", () => void invoke("cancel_job", { job_id: job }).catch(() => undefined));
        box.append(cancel);
      }
      return box;
    }
    if (scanError) {
      box.append(el("p", "field-hint", scanError));
    }
    const rescan = el("button", "secondary", scanError ? "Try scanning again" : "Rescan folder");
    rescan.type = "button";
    rescan.disabled = running !== null;
    rescan.addEventListener("click", () => void refresh(true));
    box.append(rescan);
    return box;
  }

  function render(): void {
    const blocks: HTMLElement[] = [];
    const statusBanner = scanStatusBlock();
    if (statusBanner) blocks.push(statusBanner);

    if (serverLibrary()) {
      root.replaceChildren(...blocks);
      return;
    }

    // ---- Convert to MP3 ----
    const convertBlock = el("div", "settings-block");
    convertBlock.append(el("h3", undefined, "Convert to MP3"));
    if (!folderRoot) {
      convertBlock.append(el("p", "field-hint", "Choose a music folder in Settings › Library first."));
    } else if (!convert) {
      convertBlock.append(el("p", "field-hint", scanning ? "Scanning your music folder for non-MP3 files…" : (scanError ?? "Press Rescan folder above to check for non-MP3 files.")));
    } else if (convert.files === 0) {
      convertBlock.append(el("p", undefined, "Every song in your library is an MP3."));
    } else {
      const kinds = Object.entries(convert.kinds).map(([k, n]) => `${n.toLocaleString()} ${k}`).join(", ");
      convertBlock.append(
        el("p", undefined, `${convert.files.toLocaleString()} songs in your library are not MP3s (${kinds}).`),
        el("p", "field-hint", `Each becomes an MP3 (LAME V0) beside it with the same tags and pictures${onLinux() ? "" : ", using Windows' own decoders"}. The original is then moved out of your library to “${convert.originals}”, keeping its folders, so nothing appears twice and nothing is lost. ${onLinux() ? "WMA, Opus and HE-AAC files cannot be read on Linux and stay as they are. AAC (M4A) is" : "AAC (M4A) and WMA are"} already compressed: converting loses a little quality, usually not audible at V0.`),
      );
      const go = el("button", undefined, `Convert ${convert.files.toLocaleString()} songs to MP3`);
      go.type = "button";
      go.disabled = running !== null || scanning !== null;
      go.addEventListener("click", () => {
        if (confirm(`Convert ${convert!.files} songs to MP3 and move the originals to\n${convert!.originals}?`)) void start("convert_to_mp3", "convert", convert!.files);
      });
      convertBlock.append(go);
    }
    for (const extra of [progress("convert"), report("convert")]) if (extra) convertBlock.append(extra);
    blocks.push(convertBlock);

    // ---- One tag version ----
    const id3Block = el("div", "settings-block");
    const target = v24 ? "ID3v2.4" : "ID3v2.3";
    id3Block.append(el("h3", undefined, `Make every MP3 tag ${target}`));
    if (!folderRoot) {
      id3Block.append(el("p", "field-hint", "Choose a music folder in Settings › Library first."));
    } else if (id3) {
      const versions = Object.entries(id3.versions).map(([k, n]) => `${n.toLocaleString()} ${k}`).join(", ");
      id3Block.append(el("p", undefined, `${id3.files.toLocaleString()} MP3s: ${versions}.`));
      if (id3.to_change > 0) {
        id3Block.append(el("p", "field-hint", `Rewrites the ${id3.to_change.toLocaleString()} tags that are not ${target}. Only the version changes: every value, picture and lyric stays. Each file is written to a copy and checked before it replaces the original.`));
        const go = el("button", undefined, `Rewrite ${id3.to_change.toLocaleString()} tags as ${target}`);
        go.type = "button";
        go.disabled = running !== null || scanning !== null;
        go.addEventListener("click", () => {
          if (confirm(`Rewrite ${id3!.to_change} MP3 tags as ${target}?`)) void start("standardize_id3", "id3", id3!.to_change);
        });
        id3Block.append(go);
      } else {
        id3Block.append(el("p", undefined, `Every tagged MP3 is already ${target}.`));
      }
    } else {
      id3Block.append(el("p", "field-hint", scanning ? "Checking ID3 tag versions across your library…" : (scanError ?? "Press Rescan folder above to check ID3 tag versions.")));
    }
    for (const extra of [progress("id3"), report("id3")]) if (extra) id3Block.append(extra);
    blocks.push(id3Block);

    // ---- Songs with no tag at all ----
    const untagged = id3?.versions["no tag"] ?? 0;
    const untaggedBlock = el("div", "settings-block");
    if (untagged > 0 || reports.untagged || running?.kind === "untagged") {
      untaggedBlock.append(el("h3", undefined, "Tag the untagged songs"));
      if (untagged > 0) {
        untaggedBlock.append(
          el("p", undefined, `${untagged.toLocaleString()} MP3s have no tag at all.`),
          el("p", "field-hint", `Each gets a ${target} tag made from its file and folder names: title and track number from the file name, artist, album, year and disc from the folders. Review › Fix tags can then look them up and fill in the rest.`),
        );
        const go = el("button", undefined, `Tag ${untagged.toLocaleString()} songs`);
        go.type = "button";
        go.disabled = running !== null || scanning !== null;
        go.addEventListener("click", () => {
          if (confirm(`Give ${untagged} untagged MP3s a tag from their file and folder names?`)) void start("tag_untagged", "untagged", untagged);
        });
        untaggedBlock.append(go);
      }
      for (const extra of [progress("untagged"), report("untagged")]) if (extra) untaggedBlock.append(extra);
      blocks.push(untaggedBlock);
    }

    // ---- Advanced ----
    const advanced = el("details", "settings-block");
    advanced.append(el("summary", undefined, "Advanced"));
    const label = el("label", "lib-check");
    const box = el("input");
    box.type = "checkbox";
    box.checked = v24;
    box.addEventListener("change", async () => {
      try {
        await invoke("set_tag_settings", { id3v24: box.checked });
        v24 = box.checked;
        await refresh(true);
      } catch (error) {
        box.checked = v24;
        alert(`Could not save: ${(error as { message?: string }).message ?? String(error)}`);
      }
    });
    label.append(box, document.createTextNode(" Write MP3 tags as ID3v2.4 instead of ID3v2.3"));
    advanced.append(label, el("p", "field-hint", "ID3v2.3 is read by nearly everything, including older players such as the iPod Classic, which misread ID3v2.4. Choose ID3v2.4 only if something you use needs it."));
    advanced.open = v24;
    blocks.push(advanced);

    root.replaceChildren(...blocks);
  }

  async function refresh(force = false): Promise<void> {
    if (serverLibrary()) {
      folderRoot = null;
      convert = null;
      id3 = null;
      scanning = null;
      scanError = null;
      render();
      return;
    }
    const [status, tagSettings] = await Promise.all([
      invoke<{ root: string | null }>("collection_status", { urgent: true }).catch(() => ({ root: null })),
      invoke<{ id3v24: boolean }>("get_tag_settings", { urgent: true }).catch(() => ({ id3v24: v24 })),
    ]);
    folderRoot = status.root;
    v24 = tagSettings.id3v24;
    if (!folderRoot) {
      convert = null;
      id3 = null;
      lastScannedRoot = null;
      scanning = null;
      scanError = null;
      render();
      return;
    }
    if (scanning) {
      render();
      return;
    }
    if (!force && convert && id3 && lastScannedRoot === folderRoot && lastScannedV24 === v24) {
      render();
      return;
    }

    scanError = null;
    scanning = { job: null, phase: "walk", done: 0, total: 0 };
    render();
    try {
      const { job_id } = await invoke<{ job_id: string }>("tag_tools_survey", { urgent: true });
      if (scanning) {
        scanning.job = job_id;
        render();
      }
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "unknown_command") {
        // Fallback for an older sidecar build that does not have the combined background job yet.
        try {
          const [c, i] = await Promise.all([
            invoke<ConvertSurvey>("convert_survey"),
            invoke<Id3Survey>("id3_survey"),
          ]);
          convert = c;
          id3 = i;
          lastScannedRoot = folderRoot;
          lastScannedV24 = v24;
          scanError = null;
        } catch (fallbackErr) {
          scanError = (fallbackErr as { message?: string })?.message ?? String(fallbackErr);
        } finally {
          scanning = null;
          render();
        }
        return;
      }
      scanning = null;
      scanError = (error as { message?: string })?.message ?? String(error);
      render();
    }
  }

  render();
  return { refresh };
}
