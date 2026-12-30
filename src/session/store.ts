import { PLAINLY, type SavedFile, type SavedSession } from './format';

/** What was open when Heme was used last, kept in this browser only. */
export interface LastSession {
  readonly session: SavedSession;
  /** What was open, such as `4hhb, 1mbn`. */
  readonly title: string;
  /** In milliseconds, as `Date.now` has it. */
  readonly time: number;
  /** The tab that it was in, and what came after the # in its address. */
  readonly tab: string;
  readonly address: string;
}

const DATABASE = 'heme';
const STORE = 'sessions';

type Stored = Omit<LastSession, 'session'> & {
  session: Omit<SavedSession, 'files'>;
  /** Missing in what was kept when lamps and the lens were off to begin with. */
  lit?: true;
};

/**
 * The browser's own database. It can be full or turned off; Heme then works as well, but forgets.
 * Files have a place of their own, since they are large and hardly ever change.
 */
export class SessionStore {
  private database: Promise<IDBDatabase> | null = null;
  private files: readonly SavedFile[] | null = null;

  async keep({ session, ...about }: LastSession): Promise<void> {
    const { files, ...rest } = session;
    const stored: Stored = { ...about, session: rest, lit: true };
    const same =
      this.files?.length === files.length &&
      files.every(
        (one, i) => one.data === this.files![i]!.data && one.name === this.files![i]!.name,
      );
    await this.with('readwrite', (store) => {
      store.put(stored, 'last');
      if (!same) store.put(files, 'files');
    });
    this.files = files;
  }

  async last(): Promise<LastSession | null> {
    let found: IDBRequest<Stored | undefined> | undefined;
    let files: IDBRequest<readonly SavedFile[] | undefined> | undefined;
    await this.with('readonly', (store) => {
      found = store.get('last') as IDBRequest<Stored | undefined>;
      files = store.get('files') as IDBRequest<readonly SavedFile[] | undefined>;
    });
    const stored = found?.result;
    if (!stored) return null;
    const { lit, session, ...about } = stored;
    const before = lit ? [] : PLAINLY.map((text) => ({ text }));
    const commands = [...before, ...session.commands];
    return { ...about, session: { ...session, commands, files: files?.result ?? [] } };
  }

  private async with(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void) {
    const database = await (this.database ??= open());
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      work(transaction.objectStore(STORE));
    });
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
