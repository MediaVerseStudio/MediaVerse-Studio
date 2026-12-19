// What the player does when a song cannot be played (a damaged file, a kind it cannot read, a file that is gone): it goes on to the next one, as most players
// do, but not for ever. After several failures in a row the cause is more likely the drive or the network than the songs, so it stops and goes back to where
// the trouble began. The TV app and the phone (BadSongs.kt) keep the same rule. No DOM, so it is unit tested.

/** This many songs failing one after the other stops the music. */
export const STOP_AFTER = 5;
/** A song heard for this long worked well enough: its failure starts a new count. */
export const HEARD_SECONDS = 5;

export type Failure<T> = {
  track: T;
  /** Where the song was to start, in seconds (a remembered place), so that it can be tried again from there. */
  from: number;
  /** How much of it was heard before it failed, in seconds. */
  heard: number;
  /** How many songs the queue holds: when all of them have failed there is nothing left to try. */
  queued: number;
  /** Whether another song follows that may be played instead. */
  hasNext: boolean;
};

export type Verdict<T> =
  | { act: "skip" }
  /** Nothing follows: the song stays, with the reason shown. */
  | { act: "stay" }
  /** Too many in a row: back to the song the trouble began with. */
  | { act: "stop"; track: T; from: number };

export class BadSongs<T> {
  private failures = 0;
  private first: { track: T; from: number } | null = null;

  /** A song played to its end, or the person chose one: earlier failures no longer count. */
  reset(): void {
    this.failures = 0;
    this.first = null;
  }

  failed(failure: Failure<T>): Verdict<T> {
    if (failure.heard >= HEARD_SECONDS) this.reset();
    this.failures += 1;
    this.first ??= { track: failure.track, from: failure.from };
    if (this.failures > 1 && this.failures >= Math.min(STOP_AFTER, failure.queued)) {
      const first = this.first;
      this.reset();
      return { act: "stop", ...first };
    }
    if (!failure.hasNext || failure.queued <= 1) {
      this.reset();
      return { act: "stay" };
    }
    return { act: "skip" };
  }
}
