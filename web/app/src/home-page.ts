// The Home page: shelves of albums to get back to, inspired by Zune's Quickplay. "New in your library" (file dates) comes
// first, "Recently played" uses the listening history (which can be switched off in Settings), "Needs a look" points at
// flagged tracks, and "I'm feeling lucky" spins a jukebox of covers and starts an album. Clicking an album plays it.
// All text is set with textContent.

import { coverUrl } from "./cover-art";
import { loadDisplayPrefs, systemMotionHeldBack } from "./display-prefs";
import { folderOf } from "./cover-util";
import { invoke } from "./desktop-bridge";
import { openMenu, type MenuItem } from "./context-menu";
import { el } from "./dom";
import { icon } from "./icons";
import {
  type AlbumShelfItem,
  type HistoryEntry,
  type LibraryTrack,
  type RecentFile,
  albumsByFolder,
  luckySettle,
  luckySpin,
  pinnedAlbums,
  newAlbums,
  recentlyPlayedAlbums,
} from "./home-format";
import type { PinStore } from "./pins";
import type { PlaylistStore } from "./playlists";
import type { PlayableTrack } from "./play-queue";

export type HomeDeps = {
  libraryTracks: () => LibraryTrack[];
  /** False until the first read of the library has finished (then an empty list really means an empty library). */
  libraryReady?: () => boolean;
  flaggedCount: () => number;
  /** Paths of favorite songs (D44). */
  favorites: () => string[];
  play: (tracks: PlayableTrack[], index: number) => void;
  /** "Play next" or "Add to queue": adds to what is playing instead of replacing it. */
  enqueue: (tracks: PlayableTrack[], where: "next" | "end") => void;
  openArtist: (artist: string) => void;
  go: (page: "review" | "rip" | "library" | "settings") => void;
  pins: PinStore;
  playlists: PlaylistStore;
};

/** Computes how many album rows fit cleanly in the current viewport height (2–6 rows)
 *  so shelves fill vertically instead of leaving dead space underneath. */
function computeHomeRows(viewportHeight: number, playerHeight: number): number {
  const usable = viewportHeight - playerHeight - 265;
  return Math.max(2, Math.min(6, Math.floor(usable / 178)));
}

/** Exact album count for a zero-hole 3-column rectangle with a 2x2 hero tile in columns 1-2:
 *  2 rows -> 3 albums, 3 rows -> 6 albums, 4 rows -> 9 albums, 5 rows -> 12 albums, 6 rows -> 15 albums. */
function panoramaCount(rows: number): number {
  return Math.max(3, 3 * rows - 3);
}

/** Compact side-shelf count (2-column grid for pinned albums on ultrawide sides). */
function compactShelfCount(rows: number): number {
  return Math.max(4, rows * 2);
}

/** How long a new Home page waits for its covers before it is shown without the ones still coming. */
const COVER_WAIT_MS = 250;
/** Covers that scroll past in one lucky spin (how long it takes and how it settles are chosen at random for each spin, `luckySettle`), and covers on show before the first spin. */
const SPIN_COVERS = 34;
const IDLE_COVERS = 31;

/** What the lucky jukebox shows: its covers and which one is in the middle. Kept between page rebuilds. */
type Reel = { strip: AlbumShelfItem[]; centre: number };

/** What one render builds: the page so far and the covers still loading. Each render has its own (see render()). */
type Build = { out: DocumentFragment; covers: Promise<unknown>[] };

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function initHomePage(root: HTMLElement, deps: HomeDeps): { render: () => Promise<void>; center: () => void } {
  const shelves = root.querySelector<HTMLElement>("#home-shelves")!;
  // Home is built off screen and swapped in whole, with its covers ready, and only when something changed: it is
  // rebuilt after every song, favourite, flag and library change, and emptying it first made the page jolt
  // and the covers flash (owner, 2026-11-06).
  let shown = "";
  let rendering = 0;
  let reelState: Reel | null = null;
  let spinning = false;
  let rebuildAfterSpin = false;
  let homeRows = 2;
  let hasCenteredOnce = false;
  let userScrolled = false;
  let programmaticScroll = false;

  shelves.addEventListener("scroll", () => {
    if (programmaticScroll) return;
    userScrolled = true;
  }, { passive: true });

  /** Centers the Home horizontal scroll on the middle focal shelves (favorites + feeling lucky)
   *  when the viewport is narrower than all shelves, so the user can scroll both left and right. */
  function centerShelves(): void {
    requestAnimationFrame(() => {
      const maxScroll = shelves.scrollWidth - shelves.clientWidth;
      if (maxScroll <= 4) {
        programmaticScroll = true;
        shelves.scrollLeft = 0;
        requestAnimationFrame(() => { programmaticScroll = false; });
        return;
      }
      const fav = shelves.querySelector<HTMLElement>(".home-favorites-shelf");
      const lucky = shelves.querySelector<HTMLElement>(".home-lucky");
      let targetCenter = shelves.scrollWidth / 2;
      if (fav && lucky) {
        const left = Math.min(fav.offsetLeft, lucky.offsetLeft);
        const right = Math.max(fav.offsetLeft + fav.offsetWidth, lucky.offsetLeft + lucky.offsetWidth);
        targetCenter = (left + right) / 2;
      } else if (fav) {
        targetCenter = fav.offsetLeft + fav.offsetWidth / 2;
      }
      const nextLeft = Math.max(0, Math.min(maxScroll, Math.round(targetCenter - shelves.clientWidth / 2)));
      programmaticScroll = true;
      shelves.scrollLeft = nextLeft;
      requestAnimationFrame(() => { programmaticScroll = false; });
    });
  }

  function syncHomeRows(): boolean {
    const bar = document.querySelector<HTMLElement>(".player-bar");
    const playerH = bar && !bar.hidden ? bar.getBoundingClientRect().height : 0;
    const next = computeHomeRows(window.innerHeight, playerH);
    root.style.setProperty("--home-rows", String(next));
    if (next !== homeRows) {
      homeRows = next;
      return true;
    }
    return false;
  }
  syncHomeRows();
  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    const rowsChanged = syncHomeRows();
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (root.hidden) return;
      if (rowsChanged) void render();
      else if (!userScrolled) centerShelves();
    }, 120);
  });

  const toPlayable = (t: LibraryTrack): PlayableTrack => ({ title: t.title, artist: t.artist, source_uri: t.source_uri, album: t.album });

  /** Right-click on an album or song here: play it, or add it to what is playing (owner, 2026-11-06). */
  function queueMenu(target: HTMLElement, label: string, tracks: () => PlayableTrack[], extra: MenuItem[] = []): void {
    const show = (x: number, y: number): void =>
      openMenu(x, y, [
        { label: "Play", action: () => deps.play(tracks(), 0) },
        { label: "Play next", action: () => deps.enqueue(tracks(), "next") },
        { label: "Add to queue", action: () => deps.enqueue(tracks(), "end") },
        deps.playlists.menuItem(() => tracks().map((t) => t.source_uri)),
        ...extra,
      ], label);
    target.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      show(event.clientX, event.clientY);
    });
    target.addEventListener("keydown", (event) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        const box = target.getBoundingClientRect();
        show(box.left + 20, box.bottom);
      }
    });
  }

  /** An album's cover over its first letter; the returned promise settles when the picture has been looked up. */
  function coverFor(item: AlbumShelfItem): { letter: HTMLElement; cover: HTMLImageElement; loaded: Promise<unknown> } {
    const cover = el("img", "home-cover");
    cover.alt = "";
    cover.hidden = true;
    // "Urgent": what is on the page the person is looking at is read ahead of the background wall's covers (a cover already asked for is not asked again).
    const loaded = coverUrl(item.tracks[0].source_uri, true).then((url) => {
      if (url) {
        cover.src = url;
        cover.hidden = false;
      }
    });
    return { letter: el("span", "home-cover-letter", item.album.slice(0, 1).toLocaleUpperCase()), cover, loaded };
  }

  // Smooth horizontal mouse-wheel scrolling across the Zune Quickplay panorama (without hijacking vertical scroll inside the Favorites list).
  shelves.addEventListener("wheel", (event) => {
    const target = event.target as HTMLElement | null;
    const favList = target?.closest<HTMLElement>(".home-favorites-list");
    if (favList && favList.scrollHeight > favList.clientHeight + 2) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (shelves.scrollWidth <= shelves.clientWidth + 2) return;
    event.preventDefault();
    shelves.scrollLeft += event.deltaY;
  }, { passive: false });

  function albumTile(ctx: Build, item: AlbumShelfItem, pinnedShelf = false, hero = false): HTMLElement {
    const tile = el("div", hero ? "home-tile is-hero" : "home-tile");
    const coverWrap = el("div", "home-tile-cover");
    const play = el("button", "home-tile-play");
    play.type = "button";
    play.setAttribute("aria-label", `Play ${item.album} by ${item.artist}`);
    const { letter, cover, loaded } = coverFor(item);
    ctx.covers.push(loaded);
    const playBadge = el("span", "home-tile-play-badge");
    playBadge.setAttribute("aria-hidden", "true");
    playBadge.append(icon("play", { size: hero ? 22 : 16, filled: true }));
    play.append(letter, cover, playBadge);
    play.addEventListener("click", () => deps.play(item.tracks.map(toPlayable), 0));
    queueMenu(play, item.album, () => item.tracks.map(toPlayable), ["separator", { label: `Open ${item.artist}`, action: () => deps.openArtist(item.artist) }]);
    const isPinned = pinnedShelf || deps.pins.has(item.key);
    const pin = el("button", isPinned ? "home-tile-pin is-pinned" : "home-tile-pin");
    pin.type = "button";
    pin.title = isPinned ? "Unpin from Home" : "Pin to Home";
    pin.setAttribute("aria-label", `${isPinned ? "Unpin" : "Pin"} ${item.album}`);
    pin.setAttribute("aria-pressed", String(isPinned));
    pin.append(icon("pin", { size: 14, filled: isPinned }));
    pin.addEventListener("click", (event) => {
      event.stopPropagation();
      void deps.pins.toggle(item.key, item.album, item.artist).catch(() => {});
    });
    coverWrap.append(play, pin);
    const open = el("button", "home-tile-open", item.artist);
    open.type = "button";
    open.addEventListener("click", () => deps.openArtist(item.artist));
    tile.append(coverWrap, el("strong", "home-tile-title", item.album), open);
    return tile;
  }

  function shelf(ctx: Build, title: string, note: string | null, content: HTMLElement[], kind: "new" | "history" | "pins"): void {
    const isCompact = kind === "pins";
    const section = el("section", isCompact ? `home-shelf home-shelf-${kind} home-compact-shelf` : `home-shelf home-mosaic-shelf home-shelf-${kind}`);
    const head = el("div", "home-shelf-head");
    head.append(el("h3", undefined, title));
    if (note) head.append(el("p", "field-hint", note));
    section.append(head);
    const row = el("div", isCompact ? "home-compact-grid" : "home-mosaic");
    row.append(...content);
    section.append(row);
    ctx.out.append(section);
  }

  /** Renders the focal center Favorites shelf with album artwork thumbnails for each favorite song. */
  function favoritesShelf(ctx: Build, favorites: LibraryTrack[]): void {
    const section = el("section", "home-shelf home-favorites-shelf");
    const favHead = el("div", "home-shelf-head");
    favHead.append(
      el("h3", undefined, "favorites"),
      el("p", "field-hint", favorites.length > 0 ? `♥ ${favorites.length} favorite song${favorites.length === 1 ? "" : "s"}` : "Your starred songs."),
    );

    const box = el("div", "home-favorites");
    if (favorites.length > 0) {
      const play = el("button", undefined, "▶ Play favorites");
      play.type = "button";
      play.addEventListener("click", () => deps.play(favorites.map(toPlayable), 0));
      const shuffle = el("button", "secondary", "Shuffle");
      shuffle.type = "button";
      shuffle.addEventListener("click", () => {
        const mixed = [...favorites].sort(() => Math.random() - 0.5);
        deps.play(mixed.map(toPlayable), 0);
      });
      queueMenu(play, "Favorites", () => favorites.map(toPlayable));
      const actions = el("div", "home-favorites-actions");
      actions.append(play, shuffle);
      box.append(actions);

      const favList = el("ul", "home-favorites-list");
      favorites.slice(0, 40).forEach((song, idx) => {
        const li = el("li");
        const btn = el("button", "home-fav-row");
        btn.type = "button";
        btn.setAttribute("aria-label", `Play ${song.title}${song.artist ? ` by ${song.artist}` : ""}`);

        const artWrap = el("span", "home-fav-art");
        const letter = el("span", "home-fav-letter", (song.album || song.title || "♪").slice(0, 1).toLocaleUpperCase());
        const img = el("img", "home-fav-cover");
        img.alt = "";
        img.hidden = true;
        const loaded = coverUrl(song.source_uri, true).then((url) => {
          if (url) {
            img.src = url;
            img.hidden = false;
          }
        });
        ctx.covers.push(loaded);
        const playMark = el("span", "home-fav-play-mark");
        playMark.setAttribute("aria-hidden", "true");
        playMark.append(icon("play", { size: 12, filled: true }));
        artWrap.append(letter, img, playMark);

        const meta = el("span", "home-fav-meta");
        meta.append(
          el("span", "home-fav-title", song.title),
          el("span", "home-fav-artist", song.album && song.artist ? `${song.artist} · ${song.album}` : (song.artist ?? song.album ?? "")),
        );

        btn.append(artWrap, meta);
        btn.addEventListener("click", () => deps.play(favorites.map(toPlayable), idx));
        queueMenu(
          btn,
          song.title,
          () => [toPlayable(song)],
          song.artist ? ["separator", { label: `Open ${song.artist}`, action: () => deps.openArtist(song.artist!) }] : [],
        );
        li.append(btn);
        favList.append(li);
      });
      box.append(favList);
    } else {
      box.append(el("p", "field-hint", "Click ♥ on any song in the player bar or library to keep your favorites front and center here."));
    }

    section.append(favHead, box);
    ctx.out.append(section);
  }

  /** One disc of the jukebox: the album's cover, a button that plays the album like the tiles above and below it. */
  function luckyDisc(item: AlbumShelfItem): { disc: HTMLElement; loaded: Promise<unknown> } {
    const disc = el("button", "lucky-disc");
    disc.type = "button";
    disc.title = `${item.album} — ${item.artist}`;
    disc.setAttribute("aria-label", `Play ${item.album} by ${item.artist}`);
    const { letter, cover, loaded } = coverFor(item);
    disc.append(letter, cover);
    disc.addEventListener("click", () => {
      if (!spinning) deps.play(item.tracks.map(toPlayable), 0);
    });
    queueMenu(disc, item.album, () => item.tracks.map(toPlayable), ["separator", { label: `Open ${item.artist}`, action: () => deps.openArtist(item.artist) }]);
    return { disc, loaded };
  }

  /**
   * "I'm feeling lucky": a jukebox window with a box in the middle (in the accent colour). It is full of random albums from the
   * start, and every album in it can be clicked to play, like the tiles on the other shelves. Pressing the button scrolls a long
   * strip of covers past the box, overshooting the chosen album a little and wiggling back onto it like a slot machine, and then
   * plays it. Albums not played lately are preferred.
   * The reel keeps what it shows (reelState) so the page rebuilding itself, which it does after every song, never blanks or
   * changes it. Where it rests is worked out by the stylesheet from `--i`, the number of the disc in the middle, so the box and
   * that disc stay in the middle of the window at any window size.
   */
  function luckyShelf(ctx: Build, albums: AlbumShelfItem[], recentKeys: Set<string>): void {
    const byKey = new Map(albums.map((album) => [album.key, album]));
    if (!reelState || reelState.strip.some((album) => !byKey.has(album.key))) {
      const first = luckySpin(albums, recentKeys, IDLE_COVERS, Math.random)!;
      reelState = { strip: first.strip, centre: Math.floor(IDLE_COVERS / 2) };
    } else {
      reelState.strip = reelState.strip.map((album) => byKey.get(album.key)!); // the library's current copy of each album
    }
    const state = reelState;

    const section = el("section", "home-shelf home-lucky");
    const head = el("div", "home-shelf-head home-lucky-head");
    const button = el("button", "lucky-spin-btn", spinning ? "Spinning…" : "Spin");
    button.type = "button";
    button.disabled = spinning;
    head.append(el("h3", undefined, "feeling lucky?"), button);
    const windowBox = el("div", "lucky-window");
    const reel = el("div", "lucky-reel");
    const painted = state.strip.map(luckyDisc);
    reel.append(...painted.map((p) => p.disc));
    ctx.covers.push(...painted.map((p) => p.loaded));
    reel.style.setProperty("--i", String(state.centre));
    windowBox.append(reel, el("div", "lucky-frame"));
    const status = el("p", "sr-only", "");
    status.setAttribute("aria-live", "polite");
    section.append(head, windowBox, status);
    ctx.out.append(section);

    button.addEventListener("click", () => {
      if (spinning) return;
      const spun = luckySpin(albums, recentKeys, SPIN_COVERS, Math.random);
      if (!spun) return;
      const settle = luckySettle(Math.random);
      spinning = true;
      button.disabled = true;
      button.textContent = "Spinning…";
      windowBox.classList.add("is-spinning");
      status.textContent = "Spinning…";
      void (async () => {
        try {
          reel.getAnimations().forEach((animation) => animation.cancel());
          // The new strip starts with the covers now on show, so the reel does not jump when it begins to move.
          const from = Math.max(0, state.centre - 5);
          const head = state.strip.slice(from, state.centre + 6);
          const start = state.centre - from;
          const strip = [...head, ...spun.strip];
          const winner = head.length + spun.winner;
          const next = strip.map(luckyDisc);
          await Promise.race([Promise.all(next.map((n) => n.loaded)), pause(1500)]); // covers ready, or not worth waiting for
          reel.replaceChildren(...next.map((n) => n.disc));
          reel.style.setProperty("--i", String(start));
          // Vertical slot-machine wheel: where the middle of disc `index` sits relative to the vertical centre of the window; `nudge` is a fraction of a disc.
          const at = (index: number, nudge = 0): string => `translateY(calc(-1 * (${index} * (var(--tile) + var(--gap)) + var(--tile) / 2) + ${nudge} * var(--tile)))`;
          // Windows' reduce-motion setting stops the spin, unless Settings > Display says to ignore it (a virtual machine reports it on).
          if (!systemMotionHeldBack(loadDisplayPrefs())) {
            // It runs past the album (or stops short of it), then comes to rest in a way chosen for this spin: a wiggle, a creep, a bounce or a quick snap.
            const run = reel.animate([{ transform: at(start) }, { transform: at(winner, settle.over) }], { duration: settle.spinMs, easing: settle.spinEasing, fill: "forwards" });
            await run.finished;
            const swing = reel.animate(
              [{ transform: at(winner, settle.over), easing: settle.swingEasing }, ...settle.swings.map((nudge) => ({ transform: at(winner, nudge), easing: settle.swingEasing })), { transform: at(winner, 0) }],
              { duration: settle.settleMs, fill: "forwards" },
            );
            await swing.finished;
          }
          reel.style.setProperty("--i", String(winner));
          reel.getAnimations().forEach((animation) => animation.cancel());
          const album = strip[winner];
          state.strip = strip;
          state.centre = winner;
          status.textContent = `${album.album} — ${album.artist}`;
          await pause(750);
          deps.play(album.tracks.map(toPlayable), 0);
          status.textContent = `Playing ${album.album} — ${album.artist}`;
        } catch {
          status.textContent = "The jukebox jammed. Try again.";
        } finally {
          spinning = false;
          button.disabled = false;
          button.textContent = "Spin";
          windowBox.classList.remove("is-spinning");
          if (rebuildAfterSpin) {
            rebuildAfterSpin = false;
            void render();
          }
        }
      })();
    });
  }

  async function render(): Promise<void> {
    // Not while the jukebox spins: swapping the page would replace the reel that is moving with a still copy. It is rebuilt
    // as soon as the spin ends.
    if (spinning) {
      rebuildAfterSpin = true;
      return;
    }
    const ticket = ++rendering;
    // Each render builds into its own fragment. They were one shared variable, so when a second render started while the
    // first was still waiting for the history, both added their shelves to the newer page and every shelf showed twice
    // (found 2026-11-16).
    const ctx: Build = { out: document.createDocumentFragment(), covers: [] };
    await build(ctx);
    // Covers are waited for only briefly, so the shelves do not appear only when the last picture has come over the network share (owner, 2026-11-24: Home
    // took seconds). Every tile already has its letter and its size, and a cover replaces the letter when it arrives, so nothing moves. Covers already known come at once.
    await Promise.race([Promise.all(ctx.covers), pause(COVER_WAIT_MS)]);
    if (ticket !== rendering) return; // a newer render has started
    if (spinning) {
      rebuildAfterSpin = true; // a spin began while this was being built
      return;
    }
    const urls = [...ctx.out.querySelectorAll("img")].map((img) => img.getAttribute("src") ?? "").join("|");
    const signature = `${homeRows}#${ctx.out.textContent}#${urls}#${deps.favorites().join("|")}#${deps.libraryTracks().length}`;
    if (signature === shown && shelves.childElementCount > 0) return; // nothing changed: leave the page alone
    shown = signature;
    const prevScroll = shelves.scrollLeft;
    shelves.replaceChildren(ctx.out);
    if (!hasCenteredOnce || !userScrolled) {
      hasCenteredOnce = true;
      centerShelves();
    } else {
      programmaticScroll = true;
      shelves.scrollLeft = prevScroll;
      requestAnimationFrame(() => { programmaticScroll = false; });
    }
  }

  async function build(ctx: Build): Promise<void> {
    syncHomeRows();
    const shelfLimit = panoramaCount(homeRows);
    const out = ctx.out;
    const tracks = deps.libraryTracks();
    if (tracks.length === 0) {
      // Until the library has been read, an empty list means "not loaded yet", not "no music".
      if (deps.libraryReady && !deps.libraryReady()) return;
      out.append(el("p", "empty-note", "Your library is empty. Choose a music folder on the Library page, or rip a CD."));
      return;
    }
    const albums = albumsByFolder(tracks, folderOf);

    const [recent, history] = await Promise.all([
      // Both are quick; "urgent" lets them past the Settings pages' start-up questions queued in the sidecar's ordinary lane (D192).
      invoke<{ files: RecentFile[] }>("recent_files", { limit: 240, urgent: true }).catch(() => ({ files: [] as RecentFile[] })),
      invoke<{ enabled: boolean; entries: HistoryEntry[] }>("list_history", { urgent: true }).catch(() => ({ enabled: false, entries: [] as HistoryEntry[] })),
    ]);

    // Center-out Home panorama order:
    // pins (far left, compact) | new (3 cols) | FAVORITES | FEELING LUCKY? | history (3 cols)
    // On narrower screens, the horizontal scroll starts centered on favorites + feeling lucky
    // so you can scroll smoothly left (new, pins) or right (history).
    const pinned = pinnedAlbums(deps.pins.all(), albums).slice(0, compactShelfCount(homeRows));
    if (pinned.length > 0) shelf(ctx, "pins", "Albums you pinned.", pinned.map((item) => albumTile(ctx, item, true, false)), "pins");

    const fresh = newAlbums(recent.files, albums, folderOf, shelfLimit);
    if (fresh.length > 0) shelf(ctx, "new", "Newest files first.", fresh.map((item, idx) => albumTile(ctx, item, false, idx === 0 && fresh.length >= 3)), "new");

    const byPath = new Map(tracks.map((t) => [t.source_uri, t]));
    const favorites = deps.favorites().flatMap((path) => (byPath.has(path) ? [byPath.get(path)!] : []));
    favoritesShelf(ctx, favorites);

    const lastPlayed = history.enabled ? recentlyPlayedAlbums(history.entries, albums, folderOf, 60) : [];
    luckyShelf(ctx, [...albums.values()], new Set(lastPlayed.map((item) => item.key)));

    if (history.enabled) {
      const played = lastPlayed.slice(0, shelfLimit);
      if (played.length > 0) shelf(ctx, "history", "Recently played.", played.map((item, idx) => albumTile(ctx, item, false, idx === 0 && played.length >= 3)), "history");
      else {
        const emptyHist = el("section", "home-shelf home-empty-shelf home-shelf-history");
        emptyHist.append(el("h3", undefined, "history"), el("p", "field-hint", "Albums you play will appear here. You can turn listening history off in Settings."));
        out.append(emptyHist);
      }
    } else {
      const offHist = el("section", "home-shelf home-empty-shelf home-shelf-history");
      const link = el("button", "secondary", "Open Settings");
      link.type = "button";
      link.addEventListener("click", () => deps.go("settings"));
      offHist.append(el("h3", undefined, "history"), el("p", "field-hint", "Listening history is off."), link);
      out.append(offHist);
    }
  }

  return {
    render,
    center: () => {
      userScrolled = false;
      centerShelves();
    },
  };
}
