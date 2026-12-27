const KEY = 'heme.typed';
const LIMIT = 200;

/** What was typed on the command line, remembered in this browser, for the up and down arrows. */
export class Typed {
  private readonly lines: string[] = read();
  private at = this.lines.length;
  /** What was being typed before looking back. */
  private draft = '';

  add(line: string): void {
    if (line !== this.lines.at(-1)) this.lines.push(line);
    this.lines.splice(0, this.lines.length - LIMIT);
    this.at = this.lines.length;
    this.draft = '';
    try {
      localStorage.setItem(KEY, JSON.stringify(this.lines));
    } catch {
      // Storage can be full or turned off. The lines then last until the page is closed.
    }
  }

  /** The one before (-1) or after (1) the one that `now` is, or null at the end. */
  step(by: 1 | -1, now: string): string | null {
    const next = this.at + by;
    if (next < 0 || next > this.lines.length) return null;
    if (this.at === this.lines.length) this.draft = now;
    this.at = next;
    return this.lines[next] ?? this.draft;
  }
}

function read(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((line) => typeof line === 'string') : [];
  } catch {
    return [];
  }
}
