// "A new version is out": the program looks once a week (electron/update-check.js) and shows one small card above the player bar, with a button to the download page
// and one to put it away for that version. Nothing is downloaded or installed. The switch and "Check now" are in Settings > About.

import { aboutInfo, checkUpdate, openExternal } from "./desktop-bridge";
import { el } from "./dom";
import { type UpdateMemory, due, readMemory, toShow, withAnswer } from "./update-notice-logic";

const KEY = "mediaverse.update-check.v1";
/** Not in the first moments after starting, when the library is being read. */
const FIRST_LOOK_MS = 20_000;
const LOOK_AGAIN_MS = 60 * 60 * 1000;

function load(): UpdateMemory {
  try {
    return readMemory(JSON.parse(window.localStorage.getItem(KEY) ?? "null"));
  } catch {
    return readMemory(null);
  }
}

function store(memory: UpdateMemory): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // remembering is a convenience only
  }
}

let paint: () => void = () => {};

/** The card itself. Only an installed copy looks by itself; one run from source can still use "Check now". */
export async function initUpdateNotice(root: HTMLElement): Promise<void> {
  const info = await aboutInfo().catch(() => null);
  if (!info) return;
  const current = info.version;
  paint = () => {
    const memory = load();
    const version = toShow(memory, current);
    root.hidden = !version;
    if (!version) return;
    const get = el("button", undefined, "Get it ↗");
    get.type = "button";
    get.addEventListener("click", () => void openExternal(memory.page ?? ""));
    const away = el("button", "secondary", "Skip this version");
    away.type = "button";
    away.addEventListener("click", () => {
      store({ ...load(), dismissed: version });
      paint();
    });
    root.replaceChildren(el("span", undefined, `MediaVerse Studio ${version} is out. You have ${current}.`), get, away);
  };
  paint();
  if (!info.packaged) return;
  const look = async (): Promise<void> => {
    if (!due(load(), current, Date.now())) return;
    const answer = await checkUpdate().catch(() => null);
    store(withAnswer(load(), answer, current, Date.now()));
    paint();
  };
  window.setTimeout(() => void look(), FIRST_LOOK_MS);
  window.setInterval(() => void look(), LOOK_AGAIN_MS);
}

/** The switch and the button in Settings > About. */
export function renderUpdateSettings(current: string): HTMLElement {
  const box = el("div", "field");
  const row = el("label", "check");
  const tick = el("input");
  tick.type = "checkbox";
  tick.checked = load().on;
  tick.addEventListener("change", () => {
    store({ ...load(), on: tick.checked });
    paint();
  });
  const text = el("span");
  text.append(
    el("strong", undefined, "Tell me when a new version is out"),
    el("span", "field-hint", " Looks once a week at the program's public release list on GitHub. GitHub sees your internet address and the program's version, as with any web page; nothing about you or your music is sent, and nothing is downloaded or installed."),
  );
  row.append(tick, text);
  const actions = el("div", "about-actions");
  const check = el("button", "secondary", "Check now");
  check.type = "button";
  const result = el("span", "field-hint");
  result.setAttribute("role", "status");
  const get = el("button", undefined, "Get it ↗");
  get.type = "button";
  get.hidden = true;
  let page = "";
  get.addEventListener("click", () => void openExternal(page));
  check.addEventListener("click", async () => {
    check.disabled = true;
    result.textContent = "Looking…";
    const answer = await checkUpdate().catch(() => null);
    check.disabled = false;
    // Asked for by the person: a version put away earlier is told about again once a real answer comes back.
    if (answer && answer.state !== "unknown") {
      store({ ...withAnswer(load(), answer, current, Date.now()), dismissed: null });
    }
    paint();
    const newer = answer?.state === "newer";
    get.hidden = !newer;
    page = answer?.page ?? "";
    result.textContent = newer
      ? `Version ${answer.version} is out. You have ${current}.`
      : answer?.state === "current"
        ? `You have the newest version (${current}).`
        : "The release list could not be read. Check the internet connection and try again later.";
  });
  actions.append(check, get, result);
  box.append(row, actions);
  return box;
}
