// The remembering behind update-notice.ts: when to look for a newer version, and which one to tell about. No DOM, so it is unit tested.

import type { UpdateAnswer } from "./desktop-bridge";

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type UpdateMemory = {
  on: boolean;
  /** When the program last got an answer, and the version it was then. */
  at: number;
  asked: string;
  /** The newer version found then, if there was one. */
  found: string | null;
  page: string | null;
  /** The version whose notice was put away. */
  dismissed: string | null;
};

/** What was remembered; anything odd is the default (checking is on). */
export function readMemory(raw: unknown): UpdateMemory {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (value: unknown): string | null => (typeof value === "string" && value.length > 0 && value.length < 200 ? value : null);
  return { on: v.on !== false, at: typeof v.at === "number" && Number.isFinite(v.at) ? v.at : 0, asked: text(v.asked) ?? "", found: text(v.found), page: text(v.page), dismissed: text(v.dismissed) };
}

/** Whether it is time to ask again: once a week, and at once after the program itself was updated (or the clock was turned back). */
export function due(memory: UpdateMemory, current: string, now: number): boolean {
  return memory.on && (memory.asked !== current || now - memory.at >= WEEK_MS || now < memory.at);
}

/** The version to tell about, or null. */
export function toShow(memory: UpdateMemory, current: string): string | null {
  return memory.on && memory.asked === current && memory.found && memory.found !== memory.dismissed ? memory.found : null;
}

/** An answer taken down; no answer leaves everything as it was, so it is asked again later. */
export function withAnswer(memory: UpdateMemory, answer: UpdateAnswer | null, current: string, now: number): UpdateMemory {
  if (!answer || answer.state === "unknown") return memory;
  return { ...memory, at: now, asked: current, found: answer.state === "newer" ? answer.version : null, page: answer.page };
}
