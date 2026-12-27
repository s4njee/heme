import { type Accessor, createSignal } from 'solid-js';

export interface RecentEntry {
  readonly code: string;
  readonly title: string;
}

const KEY = 'heme.recent';
const LIMIT = 8;

/** Entries that were opened, remembered in this browser. */
export function createRecent(): {
  entries: Accessor<readonly RecentEntry[]>;
  add(entry: RecentEntry): void;
} {
  let latest = read();
  const [entries, setEntries] = createSignal<readonly RecentEntry[]>(latest);
  return {
    entries,
    add(entry) {
      latest = [entry, ...latest.filter(({ code }) => code !== entry.code)].slice(0, LIMIT);
      setEntries(latest);
      try {
        localStorage.setItem(KEY, JSON.stringify(latest));
      } catch {
        // Storage can be full or turned off. The list then lasts until the page is closed.
      }
    },
  };
}

function read(): readonly RecentEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isEntry).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

function isEntry(value: unknown): value is RecentEntry {
  const entry = value as Partial<RecentEntry> | null;
  return typeof entry?.code === 'string' && typeof entry.title === 'string';
}
