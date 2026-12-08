// A small "ⓘ" button that opens a floating window with a help text laid out in headings, paragraphs and lists (owner, 2026-11-18: the long
// explanations on the Lyrics page moved out of the page into windows that are easy to read). All text is set with textContent.

import { el } from "./dom";

export type InfoBlock = { heading?: string; paragraphs?: string[]; items?: string[] };

let dialog: HTMLDialogElement | null = null;

function shared(): HTMLDialogElement {
  if (dialog?.isConnected) return dialog;
  dialog = el("dialog", "info-dialog");
  dialog.setAttribute("aria-labelledby", "info-dialog-title");
  // A click on the dark area around the window closes it.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog?.close();
  });
  document.body.append(dialog);
  return dialog;
}

/** Opens the window with `title` and `blocks`. */
export function showInfo(title: string, blocks: InfoBlock[]): void {
  const box = shared();
  const head = el("h2", undefined, title);
  head.id = "info-dialog-title";
  const body = el("div", "info-body");
  for (const block of blocks) {
    if (block.heading) body.append(el("h3", undefined, block.heading));
    for (const text of block.paragraphs ?? []) body.append(el("p", undefined, text));
    if (block.items?.length) {
      const list = el("ul");
      for (const item of block.items) list.append(el("li", undefined, item));
      body.append(list);
    }
  }
  const close = el("button", undefined, "Close");
  close.type = "button";
  close.addEventListener("click", () => box.close());
  const actions = el("div", "dialog-actions");
  actions.append(close);
  box.replaceChildren(head, body, actions);
  if (!box.open) box.showModal();
  close.focus();
}

/** The "ⓘ" button: press it to read about `title`. */
export function infoButton(title: string, blocks: InfoBlock[]): HTMLButtonElement {
  const button = el("button", "info-button", "ⓘ");
  button.type = "button";
  button.title = `About: ${title}`;
  button.setAttribute("aria-label", `About ${title}`);
  button.addEventListener("click", () => showInfo(title, blocks));
  return button;
}

let activePopover: { box: HTMLElement; trigger: HTMLButtonElement; cleanup: () => void } | null = null;

function closePopover(): void {
  if (!activePopover) return;
  activePopover.cleanup();
  activePopover.box.remove();
  activePopover.trigger.setAttribute("aria-expanded", "false");
  activePopover = null;
}

/**
 * Lightweight inline `?` progressive-disclosure help popover. Opens anchored beside the `?` button,
 * closes cleanly on Escape, outside click, or clicking `?` again.
 */
export function helpButton(title: string, summary: string, action?: { label: string; onClick: () => void }): HTMLButtonElement {
  const button = el("button", "help-badge", "?");
  button.type = "button";
  button.title = `Help: ${title}`;
  button.setAttribute("aria-label", `Help: ${title}`);
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (activePopover?.trigger === button) {
      closePopover();
      return;
    }
    closePopover();
    const box = el("div", "help-popover");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", title);
    box.append(el("strong", "help-popover-title", title), el("p", "help-popover-body", summary));
    if (action) {
      const go = el("button", "secondary help-popover-action", action.label);
      go.type = "button";
      go.addEventListener("click", () => {
        closePopover();
        action.onClick();
      });
      box.append(go);
    }
    document.body.append(box);
    const rect = button.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const left = Math.min(Math.max(12, window.innerWidth - boxRect.width - 12), Math.max(12, rect.left));
    const fitsBelow = rect.bottom + 6 + boxRect.height <= window.innerHeight - 12;
    const fitsAbove = rect.top - 6 - boxRect.height >= 12;
    const top = fitsBelow
      ? rect.bottom + 6
      : fitsAbove
        ? rect.top - boxRect.height - 6
        : Math.max(12, window.innerHeight - boxRect.height - 12);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    button.setAttribute("aria-expanded", "true");
    const onDocClick = (e: MouseEvent) => {
      if (!box.contains(e.target as Node) && e.target !== button) closePopover();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
        button.focus();
      }
    };
    const onViewportChange = () => closePopover();
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    activePopover = {
      box,
      trigger: button,
      cleanup: () => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("resize", onViewportChange);
        window.removeEventListener("scroll", onViewportChange, true);
      },
    };
  });
  return button;
}
