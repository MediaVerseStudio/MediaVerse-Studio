// The volume of a Google Cast or DLNA device while the music is cast to it. The player bar, the mute button, the mini player
// and the TV menu all act on this, never on this computer's own volume, so neither volume jumps to the other's level.

/** Where "Sound on" goes when the device was already silent and its earlier level was never seen: quiet on purpose. */
export const UNMUTE_FALLBACK = 0.1;
/** A new cast starts no louder than this. */
export const START_LIMIT = 0.2;
/** The most a new cast may start at: the level last used on this device when that was lower than the limit. */
export function startLimit(previous: number | null): number {
  return previous !== null && previous > 0 && previous < START_LIMIT ? previous : START_LIMIT;
}
/** How long after the device has answered a change before what it reports is believed again (as on the phone). */
export const HOLD_MS = 3000;

export class RemoteVolume {
  /** 0 to 1, or -1 until the device has said (or when it has no volume to read): nothing can be changed until then. */
  level = -1;
  /** Called whenever the level changes, to draw it. */
  onChange: () => void = () => {};
  private beforeMute = UNMUTE_FALLBACK;
  private unsent: number | null = null;
  private sending = false;
  private closed = false;
  private heldUntil = -Infinity;
  private readonly send: (level: number) => Promise<unknown>;
  private readonly now: () => number;
  private readonly remember: (level: number) => void;

  /**
   * `send` resolves when the device has answered. Changes go one at a time, and only the newest: a device takes a while
   * to answer, and what it reports meanwhile is the old level. `remember` is told each level, for the next cast to it.
   */
  constructor(send: (level: number) => Promise<unknown>, now: () => number = Date.now, remember: (level: number) => void = () => {}) {
    this.send = send;
    this.now = now;
    this.remember = remember;
  }

  get known(): boolean {
    return this.level >= 0;
  }

  /** What the device says its volume is (0 when muted). */
  report(level: number): void {
    if (!(level >= 0 && level <= 1) || this.sending || this.now() < this.heldUntil || level === this.level) return;
    this.level = level;
    this.keep();
    this.onChange();
  }

  /** The person chose a level. */
  set(level: number): void {
    if (!this.known || !Number.isFinite(level)) return;
    this.level = Math.min(1, Math.max(0, level));
    this.keep();
    this.unsent = this.level;
    this.onChange();
    if (!this.sending) void this.sendInTurn();
  }

  /** The cast has ended: nothing waiting is sent. */
  close(): void {
    this.closed = true;
    this.unsent = null;
  }

  private async sendInTurn(): Promise<void> {
    this.sending = true;
    while (this.unsent !== null && !this.closed) {
      const level = this.unsent;
      this.unsent = null;
      try {
        await this.send(level);
        this.heldUntil = this.now() + HOLD_MS;
      } catch {
        this.heldUntil = -Infinity; // refused: the device's next report corrects the slider (the sender says why)
      }
    }
    this.sending = false;
  }

  private keep(): void {
    if (this.level <= 0) return;
    this.beforeMute = this.level;
    this.remember(this.level);
  }

  toggleMute(): void {
    this.set(this.level > 0 ? 0 : this.beforeMute);
  }
}
