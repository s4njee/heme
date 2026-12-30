const KEY = 'heme.tab';

/** Tells tabs apart, and stays the same when one is reloaded. */
export function tabId(): string {
  try {
    const known = sessionStorage.getItem(KEY);
    if (known) return known;
    const made = crypto.getRandomValues(new Uint32Array(2)).join('-');
    sessionStorage.setItem(KEY, made);
    return made;
  } catch {
    // Storage can be turned off. A reload then can't tell what was there before.
    return '';
  }
}

const BORROWED = 'heme.borrowed';

/** The address at which this tab borrowed our own renderer. Forgotten once someone chooses. */
export function readBorrowed(): string {
  try {
    return sessionStorage.getItem(BORROWED) ?? '';
  } catch {
    return '';
  }
}

export function rememberBorrowed(hash: string): void {
  try {
    if (hash) sessionStorage.setItem(BORROWED, hash);
    else sessionStorage.removeItem(BORROWED);
  } catch {
    // Without storage, a reload opens the link anew.
  }
}

let first = true;

/** Whether the page was reloaded, and this is the first time that anyone asks. */
export function isReload(): boolean {
  if (!first) return false;
  first = false;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return entry?.type === 'reload' && tabId() !== '';
}
