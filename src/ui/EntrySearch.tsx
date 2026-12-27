import { createMemo, createSignal, For, isPending, Loading, onSettled, Show } from 'solid-js';
import { identify } from '../data/entries';
import { type EntrySummary, searchEntries } from '../data/search';
import { useApp } from '../state/app';
import { moveFocus } from './primitives/focus';
import { Icon } from './primitives/Icon';
import { TextField } from './primitives/TextField';

/** Long enough that typing a word asks the PDB once, not once for each letter. */
const TYPING_PAUSE_MS = 350;

interface Found {
  readonly entries: readonly EntrySummary[];
  readonly error?: string;
}

const NOTHING: Found = { entries: [] };

async function search(text: string): Promise<Found> {
  try {
    const entries = await searchEntries(text);
    return entries.length > 0
      ? { entries }
      : { entries, error: `Nothing in the PDB matches “${text}”.` };
  } catch (error) {
    return { entries: [], error: error instanceof Error ? error.message : String(error) };
  }
}

/** A field that finds structures by name or ID, and what it found. */
export function EntrySearch(props: {
  /** An entry was chosen and is being opened. */
  onOpen?: () => void;
  onSearching?: (searching: boolean) => void;
}) {
  const app = useApp();
  const [text, setText] = createSignal('');
  const [query, setQuery] = createSignal('');
  const found = createMemo(() => (query() ? search(query()) : NOTHING));
  let timer = 0;
  let list: HTMLUListElement | undefined;

  onSettled(() => () => clearTimeout(timer));

  /** What the text means besides a name to search for. */
  const direct = () => {
    const entry = identify(text());
    return entry && entry.kind !== 'pdb' ? entry : null;
  };
  const type = (value: string) => {
    setText(value);
    props.onSearching?.(value.trim() !== '');
    clearTimeout(timer);
    const wanted = value.trim();
    timer = window.setTimeout(() => setQuery(wanted.length > 1 ? wanted : ''), TYPING_PAUSE_MS);
  };
  const open = (code: string) => {
    props.onOpen?.();
    void app.open(code);
  };
  const focusFirst = () => list?.querySelector('button')?.focus();
  const submit = () => {
    const entry = identify(text());
    if (entry && entry.kind !== 'ligand') return open(entry.id.toLowerCase());
    clearTimeout(timer);
    setQuery(text().trim());
    focusFirst();
  };

  return (
    <form
      class="entry-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        focusFirst();
      }}
    >
      <TextField
        label="Find a structure"
        autofocus
        icon="search"
        placeholder="Name, PDB ID, UniProt accession or ligand"
        value={text()}
        onInput={type}
      />
      <Show when={text().trim()}>
        <ul
          class="entries"
          aria-label="Structures found"
          ref={(element) => (list = element)}
          onKeyDown={(event) => moveFocus(event, 'button', 'vertical')}
        >
          <Show when={direct()?.kind === 'alphafold'}>
            <EntryRow
              title={`AlphaFold model of ${direct()?.id}`}
              detail="Predicted from the sequence"
              onClick={() => open(direct()!.id)}
            />
          </Show>
          <Show when={direct()?.kind === 'ligand'}>
            <EntryRow
              title={`Ligand ${direct()?.id}`}
              detail="A small molecule on its own"
              onClick={() => open(direct()!.id)}
            />
          </Show>
          <Loading fallback={<li class="entries-note">Searching…</li>}>
            <For each={found().entries} keyed={(entry) => entry.id}>
              {(entry) => (
                <EntryRow
                  title={entry().title}
                  detail={detailOf(entry())}
                  onClick={() => open(entry().id.toLowerCase())}
                />
              )}
            </For>
            <Show when={found().error}>
              {(error) => (
                <li class="entries-note" role="status">
                  {error()}
                </li>
              )}
            </Show>
            <Show when={isPending(() => found())}>
              <li class="entries-note">Searching…</li>
            </Show>
          </Loading>
        </ul>
      </Show>
    </form>
  );
}

/** Entries that were opened before. Shows nothing when there are none. */
export function RecentEntries(props: { onOpen?: () => void }) {
  const app = useApp();
  return (
    <Show when={app.recent().length > 0}>
      <section class="recent" aria-labelledby="recent-heading">
        <h2 id="recent-heading">Opened recently</h2>
        <ul class="entries" onKeyDown={(event) => moveFocus(event, 'button', 'vertical')}>
          <For each={app.recent()} keyed={(entry) => entry.code}>
            {(entry) => (
              <EntryRow
                title={entry().title}
                detail={entry().code.toUpperCase()}
                onClick={() => {
                  props.onOpen?.();
                  void app.open(entry().code);
                }}
              />
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

function EntryRow(props: { title: string; detail: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={() => props.onClick()}>
        <Icon name="molecule" />
        <span class="entry-title">{props.title}</span>
        <span class="entry-detail">{props.detail}</span>
      </button>
    </li>
  );
}

function detailOf({ id, organism, method, resolution }: EntrySummary): string {
  const how = resolution === null ? method : `${method}, ${resolution} Å`;
  return [id, how, organism].filter(Boolean).join(' · ');
}
