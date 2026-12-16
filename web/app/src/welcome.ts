// Guided 7-step first-run Setup Wizard (docs/setup-wizard.md): helps new listeners set language, library type,
// music folder, optional FLAC archive, Jellyfin guidance, highlight colour/motion, and metadata contact/Lyric AI
// without burying them in settings tabs. Every step can be skipped and the wizard can be re-run from Settings > About.

import { DIALECTS, type Dialect } from "./dialect";
import { currentDialect, setDialect } from "./dialect-ui";
import { invoke, open } from "./desktop-bridge";
import { ACCENT_CHOICES, type Motion, loadDisplayPrefs, saveDisplayPrefs } from "./display-prefs";
import { el } from "./dom";
import { describeError, toApiError } from "./drive-format";
import { helpButton } from "./info-popup";
import { libraryMode, setLibraryMode, type LibraryMode } from "./library-mode";
import { looksLikeEmail, setupComplete, setupSteps } from "./setup-state";

const KEY = "mediaverse.welcome-seen";

type ArchiveView = { archive_enabled: boolean; archive_decided: boolean; archive_dir: string | null; library_dir: string | null };
type MetadataView = { identity: { contact: string } };

export type WizardOptions = {
  onAccentChange?: (hex: string) => void;
  onMotionChange?: (motion: Motion) => void;
  onOpenSettings?: (section: string) => void;
};

let wizardOpen = false;

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // shown again next time; harmless
  }
}

export async function showWelcomeIfNeeded(onChange: () => void, onClose: () => void, options: WizardOptions = {}): Promise<void> {
  if (seen()) return;
  let complete = false;
  try {
    const [archive, metadata] = await Promise.all([
      invoke<ArchiveView>("get_archive_settings"),
      invoke<MetadataView>("get_metadata_settings"),
    ]);
    complete = setupComplete(setupSteps({ ...archive, contact: metadata.identity?.contact ?? "" }));
  } catch {
    return;
  }
  if (complete) {
    markSeen();
    return;
  }
  await openSetupWizard(onChange, onClose, options);
}

/** Opens the 7-step Setup Wizard dialog cleanly on demand (first run or Settings > About). */
export async function openSetupWizard(onChange: () => void, onClose: () => void, options: WizardOptions = {}): Promise<void> {
  if (wizardOpen) return;
  wizardOpen = true;
  let step = 0;
  const initialMode: LibraryMode = libraryMode();
  let mode: LibraryMode = initialMode;
  let busy = "";
  let problem = "";
  let note = "";
  let archiveState: ArchiveView = { archive_enabled: false, archive_decided: false, archive_dir: null, library_dir: null };
  let contactValue = "";

  const loadSnapshot = async (): Promise<void> => {
    try {
      const [arch, meta] = await Promise.all([
        invoke<ArchiveView>("get_archive_settings"),
        invoke<MetadataView>("get_metadata_settings"),
      ]);
      archiveState = arch;
      contactValue = meta.identity?.contact ?? "";
    } catch {
      // sidecar unavailable; controls report errors if invoked
    }
  };
  try {
    await loadSnapshot();
  } catch {
    wizardOpen = false;
    return;
  }

  const screen = el("div", "welcome");
  screen.setAttribute("role", "dialog");
  screen.setAttribute("aria-modal", "true");
  screen.setAttribute("aria-labelledby", "welcome-title");
  const inner = el("div", "welcome-inner");
  const title = el("h1", "welcome-title", "Welcome to MediaVerse Studio");
  title.id = "welcome-title";
  const body = el("div", "welcome-body");
  inner.append(el("div", "welcome-bar"), title, body);
  screen.append(inner);
  document.body.append(screen);

  const closeHelpPopover = (): void => {
    document.querySelector(".help-popover")?.remove();
    for (const b of screen.querySelectorAll<HTMLButtonElement>(".help-badge[aria-expanded='true']")) {
      b.setAttribute("aria-expanded", "false");
    }
  };

  const close = (reloadMode = false): void => {
    wizardOpen = false;
    closeHelpPopover();
    markSeen();
    screen.remove();
    if (reloadMode) {
      setLibraryMode(mode);
      location.reload();
      return;
    }
    onClose();
  };

  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (busy) return;
      document.removeEventListener("keydown", onEscape);
      close(mode !== initialMode);
    }
  };
  document.addEventListener("keydown", onEscape);

  const TOTAL = 7;

  const renderStep = (): void => {
    closeHelpPopover();
    // Skip folder/archive steps when using Jellyfin server-only library.
    if (mode === "jellyfin" && (step === 2 || step === 3)) step = 4;

    const progress = el("p", "field-hint wizard-progress", `Step ${step + 1} of ${TOTAL}`);
    const content = el("div", "welcome-choice wizard-card");
    const statusLine = el("p", problem ? "result-warning" : "field-hint", busy || problem || note);
    if (!busy && !problem && !note) statusLine.hidden = true;

    const runAction = async (work: () => Promise<void>, success: string, advance = false): Promise<void> => {
      busy = "Saving…";
      problem = "";
      note = "";
      renderStep();
      try {
        await work();
        await loadSnapshot();
        onChange();
        note = success;
        if (advance) {
          note = "";
          step = Math.min(TOTAL - 1, step + 1);
        }
      } catch (thrown) {
        problem = describeError(toApiError(thrown));
      } finally {
        busy = "";
      }
      renderStep();
    };

    if (step === 0) {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "1. language"), helpButton("Language", "Sets American or British English spelling for menus, buttons, and settings. Your song tags are never changed."));
      content.append(heading, el("p", "welcome-lead", "Choose your preferred spelling."));
      for (const d of DIALECTS) {
        const row = el("label", "check");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "wizard-dialect";
        radio.checked = currentDialect() === d.id;
        radio.addEventListener("change", () => setDialect(d.id as Dialect));
        row.append(radio, el("span", undefined, `${d.label} — ${d.note}`));
        content.append(row);
      }
    } else if (step === 1) {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "2. library source"), helpButton("Library source", "Local folder mode lets MediaVerse Studio rip CDs, edit tags, add covers/lyrics, and repair your MP3 library. Jellyfin mode is for browsing and casting directly from a Jellyfin server."));
      content.append(heading, el("p", "welcome-lead", "Where does your music live?"));
      const choices: Array<[LibraryMode, string, string]> = [
        ["folder", "Music folder on this computer or network share (Recommended)", "Full library tools: high-bitrate MP3 ripping, tag cleanup, artwork, lyrics editor, and casting."],
        ["jellyfin", "Jellyfin server only", "Stream and cast straight from an existing Jellyfin server without modifying files."],
      ];
      for (const [val, label, hint] of choices) {
        const row = el("label", "check");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "wizard-lib-mode";
        radio.checked = mode === val;
        radio.addEventListener("change", () => {
          mode = val;
        });
        row.append(radio, el("span", undefined, `${label} — ${hint}`));
        content.append(row);
      }
    } else if (step === 2) {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "3. music folder"), helpButton("Music folder", "Your main playback library stays focused on high-quality MP3s so every device old and new plays them reliably."));
      content.append(heading, el("p", "welcome-lead", "Pick or create your music folder."));
      if (archiveState.library_dir) content.append(el("p", undefined, `Current folder: ${archiveState.library_dir}`));
      const pick = el("button", undefined, "Choose existing music folder…");
      pick.type = "button";
      pick.addEventListener("click", async () => {
        const chosen = await open({ directory: true, title: "Choose your music library folder" });
        if (typeof chosen !== "string") return;
        await runAction(() => invoke("import_collection", { root: chosen }), "Music folder saved.", false);
      });
      const create = el("button", "secondary", "Create “MediaVerse Music” folder…");
      create.type = "button";
      create.addEventListener("click", async () => {
        const parent = await open({ directory: true, title: "Choose where MediaVerse Music should go" });
        if (typeof parent !== "string") return;
        await runAction(async () => {
          const made = await invoke<{ path: string }>("create_folder", { parent, name: "MediaVerse Music" });
          await invoke("import_collection", { root: made.path });
        }, "Created and linked MediaVerse Music folder.", false);
      });
      const row = el("div", "setup-buttons");
      row.append(pick, create);
      content.append(row);
    } else if (step === 3) {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "4. flac archive"), helpButton("Lossless FLAC Archive", "Optional separate archive for bit-perfect FLAC backups when ripping CDs. Your daily playback library stays fast and MP3-focused."));
      content.append(heading, el("p", "welcome-lead", "Keep separate lossless FLAC masters when ripping CDs?"));
      const yes = el("button", archiveState.archive_enabled ? undefined : "secondary", "Yes, choose an archive folder…");
      yes.type = "button";
      yes.addEventListener("click", async () => {
        const chosen = await open({ directory: true, title: "Choose FLAC archive folder" });
        if (typeof chosen !== "string") return;
        await runAction(async () => {
          await invoke("set_archive_dir", { path: chosen });
          await invoke("set_archive_enabled", { enabled: true });
        }, `FLAC archive set to ${chosen}.`, false);
      });
      const no = el("button", archiveState.archive_decided && !archiveState.archive_enabled ? undefined : "secondary", "No, keep MP3 copies only");
      no.type = "button";
      no.addEventListener("click", () => {
        void runAction(() => invoke("set_archive_enabled", { enabled: false }), "Set to MP3 copies only.", false);
      });
      if (archiveState.archive_enabled && archiveState.archive_dir) {
        content.append(el("p", undefined, `Archive folder: ${archiveState.archive_dir}`));
      }
      const row = el("div", "setup-buttons");
      row.append(yes, no);
      content.append(row);
    } else if (step === 4) {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "5. jellyfin & phones/tvs"), helpButton("Jellyfin & Casting", "Connect to Jellyfin to stream anywhere or sync with your phone and Samsung/Google TV apps."));
      content.append(
        heading,
        el("p", "welcome-lead", "Share with TVs and connect Jellyfin"),
        el("p", "field-hint", mode === "jellyfin"
          ? "After closing setup, Settings > Jellyfin lets you pick your server and sign in."
          : "You can pair Samsung/Google TVs under Settings > TV, or add a Jellyfin server under Settings > Jellyfin."),
      );
      if (options.onOpenSettings) {
        const openJf = el("button", "secondary", "Open Jellyfin settings after setup");
        openJf.type = "button";
        openJf.addEventListener("click", () => {
          document.removeEventListener("keydown", onEscape);
          const changedMode = mode !== initialMode;
          close(changedMode);
          options.onOpenSettings?.("jellyfin");
        });
        content.append(openJf);
      }
    } else if (step === 5) {
      const prefs = loadDisplayPrefs();
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "6. look & feel"), helpButton("Appearance", "Choose your highlight colour and how much background motion you prefer. Now Playing always adapts to your album artwork."));
      content.append(heading, el("p", "welcome-lead", "Highlight colour & motion"));
      const swatches = el("div", "accent-swatches");
      const nameOut = el("p", "field-hint", ACCENT_CHOICES.find((c) => c.hex === prefs.accent)?.name ?? "");
      for (const choice of ACCENT_CHOICES) {
        const lbl = el("label", "accent-swatch");
        lbl.title = `${choice.name} (${choice.hex} → ${choice.secondary})`;
        lbl.style.setProperty("--swatch", `linear-gradient(135deg, ${choice.hex} 0%, ${choice.secondary} 100%)`);
        const r = el("input");
        r.type = "radio";
        r.name = "wizard-accent";
        r.checked = prefs.accent === choice.hex;
        r.setAttribute("aria-label", choice.name);
        r.addEventListener("change", () => {
          const next = { ...loadDisplayPrefs(), accent: choice.hex };
          saveDisplayPrefs(next);
          options.onAccentChange?.(choice.hex);
          nameOut.textContent = choice.name;
        });
        lbl.append(r);
        swatches.append(lbl);
      }
      const motionRow = el("div", "setup-buttons");
      for (const [m, text] of [["full", "Full motion"], ["gentle", "Gentle"], ["still", "Still"]] as Array<[Motion, string]>) {
        const b = el("button", prefs.motion === m ? undefined : "secondary", text);
        b.type = "button";
        b.addEventListener("click", () => {
          saveDisplayPrefs({ ...loadDisplayPrefs(), motion: m });
          options.onMotionChange?.(m);
          renderStep();
        });
        motionRow.append(b);
      }
      content.append(swatches, nameOut, motionRow);
    } else {
      const heading = el("div", "wizard-step-head");
      heading.append(el("h2", undefined, "7. lookups & lyric ai"), helpButton("Contact Email & AI", "MusicBrainz, gnudb, and LRCLIB request a contact email so their operators can reach users if a client misbehaves. Lyric AI models can be configured anytime in Settings > Lyrics."));
      content.append(heading, el("p", "welcome-lead", "Metadata email & optional Lyric AI"));
      const form = el("form", "setup-name");
      form.noValidate = true;
      const email = el("input");
      email.type = "email";
      email.value = contactValue;
      email.placeholder = "name@example.com";
      email.setAttribute("aria-label", "Contact email for metadata lookups");
      email.addEventListener("input", () => {
        contactValue = email.value;
      });
      const saveBtn = el("button", "secondary", "Save email");
      saveBtn.type = "submit";
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!looksLikeEmail(email.value)) {
          problem = "Please enter a valid email address (or skip this step).";
          renderStep();
          return;
        }
        void runAction(() => invoke("set_metadata_settings", { settings: { identity: { contact: email.value.trim() } } }), "Contact email saved.", false);
      });
      form.append(email, saveBtn);
      content.append(form, el("p", "field-hint", "Want automatic lyric syncing/drafts? Open Settings > Lyrics to pick and download optional local AI models."));
    }

    const nav = el("div", "wizard-nav");
    if (step > 0) {
      const back = el("button", "secondary", "Back");
      back.type = "button";
      back.disabled = !!busy;
      back.addEventListener("click", () => {
        problem = "";
        note = "";
        step = mode === "jellyfin" && step === 4 ? 1 : step - 1;
        renderStep();
      });
      nav.append(back);
    }
    const skip = el("button", "welcome-later", step === TOTAL - 1 ? "Finish" : "Skip setup for now");
    skip.type = "button";
    skip.disabled = !!busy;
    skip.addEventListener("click", () => {
      document.removeEventListener("keydown", onEscape);
      close(mode !== initialMode);
    });
    if (step < TOTAL - 1) {
      const next = el("button", undefined, "Next");
      next.type = "button";
      next.disabled = !!busy;
      next.addEventListener("click", () => {
        problem = "";
        note = "";
        step += 1;
        renderStep();
      });
      nav.append(next, skip);
    } else {
      const finish = el("button", undefined, "Start using MediaVerse Studio");
      finish.type = "button";
      finish.disabled = !!busy;
      finish.addEventListener("click", () => {
        document.removeEventListener("keydown", onEscape);
        close(mode !== initialMode);
      });
      nav.append(finish);
      if (options.onOpenSettings && mode !== "jellyfin") {
        const aiBtn = el("button", "secondary", "Open Lyric AI settings");
        aiBtn.type = "button";
        aiBtn.disabled = !!busy;
        aiBtn.addEventListener("click", () => {
          document.removeEventListener("keydown", onEscape);
          close(mode !== initialMode);
          options.onOpenSettings?.("lyrics");
        });
        nav.append(aiBtn);
      }
    }
    body.replaceChildren(progress, content, statusLine, nav);
  };

  renderStep();
}
