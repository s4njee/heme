/** Slower than about 30 pictures a second, turning something no longer feels direct. */
const TOO_SLOW = 34;
/** Loading a structure can hold a picture up for long, which says nothing about the next one. */
const LONGEST = 100;
/** How much each picture counts. It takes several slow ones in a row to be sure. */
const SHARE = 0.08;

/** Finds out whether the graphics card keeps up while things move. */
export class Pace {
  /** Whether it was too slow. That stays, as it would only be too slow again. */
  slow = false;
  private average = 16;
  private last: number | null = null;

  /** A picture of something that moves was drawn at `time`, in milliseconds. */
  drew(time: number): void {
    if (this.last !== null) {
      this.average += SHARE * (Math.min(LONGEST, time - this.last) - this.average);
      this.slow ||= this.average > TOO_SLOW;
    }
    this.last = time;
  }

  /** Nothing moves, so the time until the next picture means nothing. */
  rest(): void {
    this.last = null;
  }
}
