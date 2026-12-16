// Settings > Jellyfin > Profiles (D213): picks which Jellyfin profile this computer uses (so favorites,
// playlists and shared flags match your phone and TV), adds new profiles (with the administrator's name and
// password, used once and not kept), and copies an existing account's favorites and playlists into a profile.
// Text is set with textContent. The logic is in jellyfin-profiles.ts.

import type { ServerUser, Session } from "../phone/jellyfin-phone.ts";
import { el } from "./dom";
import { chosenServer, desktopJellyfin, deviceId, onChosenServerChange, savedDesktopSession, SESSION_STORE, writeSaved } from "./jellyfin-desktop";
import { copyIntoProfile, createProfile, describeCopy, listProfiles, openProfile, shareFlagLists } from "./jellyfin-profiles.ts";
import { serverLibrary, serverSongId } from "./library-mode";
import { tailKey } from "./playlist-sync.ts";

export type ProfilesSettingsDeps = {
  /** This computer's favorite songs (file paths, or server names when the server alone is the library). */
  favorites: () => string[];
};

const button = (text: string, className = "secondary"): HTMLButtonElement => {
  const b = el("button", className, text);
  b.type = "button";
  return b;
};

function field(label: string, type = "text"): { row: HTMLElement; input: HTMLInputElement } {
  const input = el("input");
  input.type = type;
  input.autocomplete = "off";
  input.spellcheck = false;
  const row = el("label", "profile-field");
  row.append(el("span", undefined, label), input);
  return { row, input };
}

const said = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : "That did not work.");

export function renderProfilesSettings(root: HTMLElement, deps: ProfilesSettingsDeps): { refresh: () => void } {
  root.className = "profiles-settings";
  const jf = desktopJellyfin();
  const listed = el("p", "field-hint");
  const picker = el("div", "profile-picker");
  const status = el("p", "field-hint");
  status.setAttribute("role", "status");

  const name = field("New profile's name");
  const adminName = field("Administrator's name");
  const adminPassword = field("Administrator's password", "password");
  const add = button("Add profile", "");
  const form = el("div", "profile-form");
  form.append(name.row, adminName.row, adminPassword.row, add);
  const addDisclosure = el("details", "profile-disclosure");
  addDisclosure.append(el("summary", undefined, "Add a new profile"), form);

  const into = el("select");
  const intoRow = el("label", "profile-field");
  intoRow.append(el("span", undefined, "Copy into"), into);
  const hide = el("input");
  hide.type = "checkbox";
  hide.checked = true;
  const hideRow = el("label", "check");
  const hideText = el("span");
  hideRow.append(hide, hideText);
  const copy = button("Copy favorites and playlists");
  const copyNote = el("p", "field-hint");
  const copyForm = el("div", "profile-form");
  copyForm.append(copyNote, intoRow, hideRow, copy);
  const copyDisclosure = el("details", "profile-disclosure");
  copyDisclosure.append(el("summary", undefined, "Copy favorites and playlists into a profile"), copyForm);

  let profiles: ServerUser[] = [];
  let currentUser: ServerUser | null = null;
  let account = "";
  let busy = false;
  let looking = false;
  let openedOnce = false;

  async function useProfile(profile: ServerUser): Promise<void> {
    const server = chosenServer();
    if (!server) return;
    status.textContent = `Switching to ${profile.name}…`;
    const next = await openProfile(jf, server, profile.name);
    writeSaved(SESSION_STORE, next);
    if (serverLibrary()) {
      await window.mediaVerse?.jellyfinStreamSession?.({
        base: next.base,
        token: next.token,
        userId: next.userId,
        deviceId: next.deviceId ?? deviceId(),
      }).catch(() => undefined);
    }
    window.dispatchEvent(new Event("mediaverse-jellyfin-session"));
    currentUser = profile;
    account = "";
    status.textContent = `Now using profile ${profile.name} on ${server.name}.`;
  }

  function draw(): void {
    const server = chosenServer();
    addDisclosure.hidden = !server;
    const session = savedDesktopSession();
    copyDisclosure.hidden = !server || !session || profiles.length === 0 || !account;

    if (!server) {
      listed.textContent = "Choose your default server above (Use this server) to pick or add a profile.";
    } else if (looking) {
      listed.textContent = `Looking for profiles on ${server.name}…`;
    } else if (currentUser && profiles.some((p) => p.id === currentUser!.id)) {
      listed.textContent = `This computer is signed in with the ${currentUser.name} profile on ${server.name}.`;
    } else if (currentUser) {
      listed.textContent = `This computer is signed in as ${currentUser.name}${currentUser.admin ? " (administrator)" : ""}. Pick a profile below to use it here.`;
    } else if (profiles.length > 0) {
      listed.textContent = `Pick your profile on ${server.name} to sign in without a password:`;
    } else {
      listed.textContent = `No profiles on ${server.name} yet. Add one below.`;
    }

    if (!looking && server && !openedOnce) {
      openedOnce = true;
      addDisclosure.open = profiles.length === 0;
    }

    picker.replaceChildren();
    picker.hidden = !server || profiles.length === 0;
    for (const profile of profiles) {
      const active = currentUser?.id === profile.id;
      const row = el("div", active ? "profile-row is-active" : "profile-row");
      const label = el("strong", "profile-row-name", profile.name);
      row.append(label);
      if (active) {
        row.append(el("span", "profile-badge", "Using this profile"));
      } else {
        const pick = button("Use this profile", "");
        pick.disabled = busy;
        pick.addEventListener("click", () => void run(() => useProfile(profile)));
        row.append(pick);
      }
      picker.append(row);
    }

    const chosen = into.value;
    into.replaceChildren(
      ...profiles.map((p) => {
        const option = el("option", undefined, p.name);
        option.value = p.name;
        return option;
      }),
    );
    if (profiles.some((p) => p.name === chosen)) into.value = chosen;
    copyNote.textContent = `Copies the favorites and playlists of the account this computer is signed in with (${account}), and this computer's own favorites. Nothing is deleted.`;
    hideText.textContent = `Hide ${account}'s playlists from the profiles (they stay on ${account}), so no list shows twice`;
    add.disabled = busy;
    copy.disabled = busy;
  }

  async function refresh(): Promise<void> {
    const server = chosenServer();
    looking = !!server;
    draw();
    if (!server) {
      profiles = [];
      currentUser = null;
      account = "";
      return;
    }
    try {
      profiles = await listProfiles(jf, server.base);
      const session = savedDesktopSession();
      const me = session && session.serverId === server.id ? await jf.me(session).catch(() => null) : null;
      currentUser = me;
      // An account that is itself a profile has nothing to move.
      account = me && !profiles.some((p) => p.id === me.id) ? me.name : "";
    } catch (thrown) {
      status.textContent = said(thrown);
    }
    looking = false;
    draw();
  }

  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    draw();
    try {
      await work();
    } catch (thrown) {
      status.textContent = said(thrown);
    } finally {
      busy = false;
      draw();
    }
  }

  /** Everyone on the server may check and clear the flags: this computer's account lets the others in. */
  async function letEveryoneAtTheFlags(session: Session | null): Promise<void> {
    if (session) await shareFlagLists(jf, session).catch(() => 0);
  }

  add.addEventListener("click", () =>
    void run(async () => {
      const server = chosenServer();
      if (!server) return;
      status.textContent = "Adding the profile…";
      const password = adminPassword.input.value;
      adminPassword.input.value = ""; // not kept, whatever comes of it
      const made = await createProfile(jf, server, { name: adminName.input.value, password }, name.input.value);
      name.input.value = "";
      await letEveryoneAtTheFlags(savedDesktopSession());
      await refresh();
      into.value = made.name;
      status.textContent = `${made.name} was added. Click “Use this profile” above or pick it on your phone or TV.`;
    }),
  );

  copy.addEventListener("click", () =>
    void run(async () => {
      const server = chosenServer();
      const from = savedDesktopSession();
      const wanted = into.value;
      if (!server || !from || !wanted) return;
      if (!window.confirm(`Copy ${account}'s favorites and playlists, and this computer's favorites, into the profile ${wanted}?${hide.checked ? `\n\n${account}'s playlists will then show only to ${account}.` : ""}`)) return;
      status.textContent = "Copying…";
      const to = await openProfile(jf, server, wanted);
      try {
        const report = await copyIntoProfile(jf, from, to, { hideOriginals: hide.checked }, (text) => (status.textContent = `Copying… ${text}`));
        const here = deps.favorites();
        let added = 0;
        let missing = 0;
        if (here.length) {
          const songs = await jf.serverSongs(from);
          const byTail = new Map<string, string[]>();
          for (const song of songs) byTail.set(tailKey(song.path), [...(byTail.get(tailKey(song.path)) ?? []), song.id]);
          const have = new Set(await jf.favoriteIds(to));
          for (const path of here) {
            // A file the server holds once under the same folders and name; two alike are left alone rather than guessed.
            const found = serverSongId(path) ? [serverSongId(path)!] : (byTail.get(tailKey(path)) ?? []);
            if (found.length !== 1) missing++;
            else if (!have.has(found[0]!)) {
              await jf.setFavorite(to, found[0]!, true);
              have.add(found[0]!);
              added++;
            }
          }
        }
        await letEveryoneAtTheFlags(from);
        status.textContent = `${describeCopy(report, wanted)}${added ? ` ${added} of this computer's favorites added.` : ""}${missing ? ` ${missing} of this computer's favorites could not be matched to a song on the server.` : ""}`;
      } finally {
        await jf.signOut(to).catch(() => undefined);
      }
    }),
  );

  onChosenServerChange(() => {
    openedOnce = false;
    void refresh();
  });
  root.replaceChildren(
    el("h4", undefined, "Profiles"),
    el("p", "field-hint", "A profile has its own favorites, playlists and listening history, with no password: pick yours on this computer, your phone or your TV."),
    listed,
    picker,
    status,
    copyDisclosure,
    addDisclosure,
  );
  draw();
  return { refresh: () => void refresh() };
}
