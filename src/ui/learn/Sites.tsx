import { createMemo, createSignal, For, Loading, Show } from 'solid-js';
import {
  type Annotation,
  ANNOTATION_KINDS,
  ANNOTATION_NAMES,
  fetchUniprot,
  type UniprotEntry,
} from '../../data/annotations';
import type { EntryFacts, UniprotAlignment } from '../../engine';
import { useApp } from '../../state/app';
import { placesOf, type Track, TRACK_COLORS } from '../../state/learn';
import { ask } from '../analysis/asked';
import { Button } from '../primitives/Button';
import { Term } from './Term';

interface Looked {
  readonly entry?: UniprotEntry;
  readonly error?: string;
}

/** Nothing here throws: a panel says what went wrong instead. */
async function look(accession: string): Promise<Looked> {
  try {
    return { entry: await fetchUniprot(accession) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'UniProt couldn’t be reached.' };
  }
}

const selectionFor = (object: string, chain: string, from: number, to: number) =>
  `${object} and chain ${chain} and resi ${from === to ? from : `${from}-${to}`}`;

/** What UniProt says this protein does, put on the chains of the structure (E13-S9). */
export function Sites(props: { object: string }) {
  const app = useApp();
  const facts = createMemo(() => ask(app, (engine) => engine.entry(props.object)).value);
  const alignments = createMemo<readonly UniprotAlignment[]>(() => facts()?.alignments ?? []);
  const accessions = createMemo(() => [...new Set(alignments().map(({ accession }) => accession))]);
  return (
    <Show
      when={accessions().length > 0}
      fallback={
        <p>
          {facts()
            ? 'This file names no UniProt entry for its chains, so Heme has nothing to map onto them. The structure’s own notes are on the residue card.'
            : 'Open a structure first.'}
        </p>
      }
    >
      <For each={accessions()}>
        {(accession) => (
          <Entry
            accession={accession}
            object={props.object}
            alignments={alignments().filter((one) => one.accession === accession)}
            facts={facts()}
          />
        )}
      </For>
    </Show>
  );
}

function Entry(props: {
  accession: string;
  object: string;
  alignments: readonly UniprotAlignment[];
  facts: EntryFacts | null;
}) {
  const app = useApp();
  const looked = createMemo(() => look(props.accession));
  const entry = () => looked().entry;
  const chains = () => props.alignments.map(({ chain }) => chain);
  const shown = createMemo(() => {
    const found = entry();
    if (!found) return [];
    return ANNOTATION_KINDS.map((kind) => ({
      kind,
      items: found.annotations.filter((one) => one.kind === kind),
    })).filter(({ items }) => items.length > 0);
  });
  const tracksOf = (found: UniprotEntry): Track[] =>
    props.alignments.flatMap((alignment) =>
      found.annotations.flatMap((annotation) => {
        // Cleavage sites and mutagenesis would bury the sequence; they stay in the list only.
        if (annotation.kind === 'site' || annotation.kind === 'mutagenesis') return [];
        return placesOf(annotation, alignment).map((place) => ({
          object: props.object,
          chain: alignment.chain,
          kind: annotation.kind,
          label: annotation.label,
          ...place,
        }));
      }),
    );
  /** The chains of the other proteins in the structure keep their marks. */
  const isOurs = (one: Track) => one.object === props.object && chains().includes(one.chain);
  const marked = () => app.tracks().some(isOurs);
  const mark = (found: UniprotEntry) => {
    const others = app.tracks().filter((one) => !isOurs(one));
    app.setTracks(marked() ? others : [...others, ...tracksOf(found)]);
  };
  return (
    <Loading fallback={<p class="learn-part">Asking UniProt about {props.accession}…</p>}>
      <section class="learn-part" aria-label={`UniProt ${props.accession}`}>
        <header class="learn-card-head">
          <h3>{entry()?.protein || props.accession}</h3>
          <Show when={entry()}>
            {(found) => (
              <Button onClick={() => mark(found())}>
                {marked() ? 'Hide the tracks' : 'Mark the sequence'}
              </Button>
            )}
          </Show>
        </header>
        <p class="learn-codes">
          <span>{props.accession}</span>
          <Show when={entry()?.name}>{(name) => <span>{name()}</span>}</Show>
          <span>{`chain ${chains().join(', ')}`}</span>
        </p>
        <Show when={looked().error}>{(error) => <p class="learn-problem">{error()}</p>}</Show>
        <Show when={entry()?.about}>{(about) => <p>{about()}</p>}</Show>
        <p>
          <a
            href={`https://www.uniprot.org/uniprotkb/${props.accession}`}
            target="_blank"
            rel="noreferrer noopener"
          >
            {`${props.accession} at UniProt`}
          </a>{' '}
          · <Term name="uniprot" />
        </p>
        <For each={shown()}>
          {({ kind, items }) => (
            <div class="learn-group">
              <h4>
                <span
                  class="learn-swatch"
                  style={{ background: TRACK_COLORS[kind] }}
                  aria-hidden="true"
                />
                {`${ANNOTATION_NAMES[kind]} (${items.length})`}
              </h4>
              <ul class="learn-annotations">
                <For each={items}>
                  {(annotation) => (
                    <Item
                      annotation={annotation}
                      object={props.object}
                      alignments={props.alignments}
                    />
                  )}
                </For>
              </ul>
            </div>
          )}
        </For>
        <Show when={entry() && shown().length === 0}>
          <p>{`UniProt lists no features of the kinds Heme shows for ${props.accession}.`}</p>
        </Show>
      </section>
    </Loading>
  );
}

function Item(props: {
  annotation: Annotation;
  object: string;
  alignments: readonly UniprotAlignment[];
}) {
  const app = useApp();
  const [open, setOpen] = createSignal(false);
  /** Where it is in each chain that reaches it. */
  const places = createMemo(() =>
    props.alignments.flatMap((alignment) =>
      placesOf(props.annotation, alignment).map((place) => ({ chain: alignment.chain, ...place })),
    ),
  );
  const selection = () =>
    places()
      .map(({ chain, from, to }) => `(${selectionFor(props.object, chain, from, to)})`)
      .join(' or ');
  const where = () => {
    const all = places();
    if (all.length === 0) return 'not in this structure';
    const [first] = all;
    const spans = all
      .filter(({ chain }) => chain === first!.chain)
      .map(({ from, to }) => (from === to ? `${from}` : `${from}–${to}`));
    const names = [...new Set(all.map(({ chain }) => chain))];
    return `chain ${names.join(', ')} ${spans.join(' and ')}`;
  };
  const label = () => {
    const { label: own, ligand } = props.annotation;
    return ligand && !own.toLowerCase().includes(ligand.toLowerCase())
      ? `${own} for ${ligand}`
      : own;
  };
  return (
    <li>
      <button
        type="button"
        class="learn-annotation"
        disabled={places().length === 0}
        onClick={() => {
          void app.run(`select site, ${selection()}`);
          void app.run(`zoom ${selection()}, 6`);
        }}
      >
        <span class="learn-annotation-label">
          {label() || ANNOTATION_NAMES[props.annotation.kind]}
        </span>
        <span class="learn-annotation-where">{where()}</span>
      </button>
      <Show when={props.annotation.description && props.annotation.description !== label()}>
        <>
          <button type="button" class="link" onClick={() => setOpen((on) => !on)}>
            {open() ? 'Less' : 'More'}
          </button>
          <Show when={open()}>
            <p class="learn-annotation-note">{props.annotation.description}</p>
          </Show>
        </>
      </Show>
    </li>
  );
}
