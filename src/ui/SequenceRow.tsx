import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import type { Rgb, SequenceChain, SequenceLook, SequenceResidue } from '../engine';
import { useApp } from '../state/app';
import { TRACK_COLORS } from '../state/learn';
import {
  type AlignedChain,
  isNumbered,
  type Layout,
  type Range,
  residueAt,
  type SequenceMode,
  toFasta,
} from '../state/sequence';
import { count } from '../util/text';
import { Icon } from './primitives/Icon';
import type { Row } from './SequenceStrip';
import { readable } from './theme/molecule-colors';

/** Residues are drawn this many at a time, so that scrolling makes only a few new ones. */
const CHUNK = 50;

export function SequenceRow(props: {
  row: Row;
  top: number;
  height: number;
  labelWidth: number;
  /** Whether there are other objects to tell this one from. */
  several: boolean;
  mode: SequenceMode;
  layout: Layout;
  /** What is in view, in pixels from the start of the strip. */
  shown: Range;
  found: readonly Range[];
  drag: Range | null;
  onSelectChain: (extend: boolean) => void;
}) {
  const app = useApp();
  const chain = createMemo(() => props.row.chain);
  const look = createMemo(() => {
    // It can change whenever these do.
    app.objects();
    app.selections();
    const { object } = props.row;
    const { id } = chain();
    return app.ask((engine) => engine.sequenceLook(object, id)) ?? null;
  });
  const layout = createMemo(() => props.layout);
  const chunks = createMemo(() => {
    const first = Math.max(0, residueAt(props.layout, props.shown.from, true));
    const last = residueAt(props.layout, props.shown.to, true);
    const [from, to] = [Math.floor(first / CHUNK), Math.floor(last / CHUNK)];
    return last < 0 ? [] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
  const found = createMemo(() => {
    const flags = new Uint8Array(chain().residues.length);
    for (const { from, to } of props.found) flags.fill(1, from, to + 1);
    return flags;
  });
  /** The residue under the pointer, here or in the 3D view. */
  const hovered = createMemo(() => {
    const at = app.hover();
    if (!at || at.object !== props.row.object || at.chain !== chain().id) return -1;
    return chain().residues.findIndex(({ start, end }) => start <= at.atom && at.atom < end);
  });
  const box = (from: number, to: number) => {
    const { starts, widths } = props.layout;
    if (from >= starts.length || to >= starts.length) return { display: 'none' };
    const width = Math.max(2, starts[to]! + widths[to]! - starts[from]!);
    return { left: `${starts[from]}px`, width: `${width}px` };
  };
  /** UniProt features that fall in this chain, as places in the strip (E13-S9). */
  const marks = createMemo(() => {
    const { residues } = chain();
    return app
      .tracks()
      .filter((one) => one.object === props.row.object && one.chain === chain().id)
      .flatMap((one) => {
        // The strip writes author numbering with any insertion code; features have plain numbers.
        const from = residues.findIndex(({ number }) => Number.parseInt(number, 10) === one.from);
        const to = residues.findLastIndex(({ number }) => Number.parseInt(number, 10) === one.to);
        return from < 0 || to < from ? [] : [{ ...one, at: [from, to] as const }];
      });
  });
  const name = () => (props.several ? `${props.row.object} ${chain().id}` : chain().id);
  const title = () => {
    const about = chain().description || 'Ligands and ions';
    return `Chain ${chain().id} of ${props.row.object}: ${about}`;
  };

  return (
    <div
      class={[
        'sequence-row',
        `sequence-row-${props.mode}`,
        { 'sequence-row-below': props.row.aligned?.isFirst === false },
      ]}
      role="group"
      aria-label={`Chain ${chain().id} of ${props.row.object}`}
      style={{ top: `${props.top}px`, height: `${props.height}px` }}
    >
      <div class="sequence-label" style={{ width: `${props.labelWidth}px` }}>
        <button
          type="button"
          class="sequence-name"
          title={title()}
          aria-label={`Select chain ${name()}`}
          onClick={(event) => props.onSelectChain(event.shiftKey)}
        >
          <Show when={props.several}>
            <span>{props.row.object}</span>
          </Show>
          <strong>{chain().id}</strong>
        </button>
        <Show when={chain().polymer > 0}>
          <CopyButton name={name()} text={() => toFasta(props.row.object, chain())} />
        </Show>
      </div>
      <div class="sequence-track">
        <Show
          when={props.mode === 'chains'}
          fallback={
            <For each={chunks()}>
              {(chunk) => (
                <Chunk
                  chain={chain()}
                  chunk={chunk}
                  layout={layout()}
                  look={look()}
                  found={found()}
                  identical={props.row.aligned?.identical ?? null}
                  letters={props.mode !== 'three'}
                />
              )}
            </For>
          }
        >
          <Bar chain={chain()} layout={layout()} look={look()} found={props.found} />
        </Show>
        <Show when={props.row.aligned}>
          {(aligned) => (
            <svg class="sequence-gaps" aria-hidden="true">
              <path d={dashes(aligned().gaps)} />
            </svg>
          )}
        </Show>
        <For each={marks()}>
          {(mark) => (
            <div
              class="sequence-mark"
              title={`${mark.label} (${mark.kind.replace('_', ' ')})`}
              style={{ ...box(mark.at[0], mark.at[1]), background: TRACK_COLORS[mark.kind] }}
            />
          )}
        </For>
        <Show when={hovered() >= 0}>
          <div class="sequence-hover" style={box(hovered(), hovered())} />
        </Show>
        <Show when={props.drag}>
          {(drag) => (
            <div
              class="sequence-drag"
              style={box(Math.min(drag().from, drag().to), Math.max(drag().from, drag().to))}
            />
          )}
        </Show>
      </div>
    </div>
  );
}

function CopyButton(props: { name: string; text: () => string }) {
  const [state, setState] = createSignal<'idle' | 'done' | 'failed'>('idle');
  const label = () =>
    ({
      idle: `Copy chain ${props.name} as FASTA`,
      done: 'Copied',
      failed: 'The browser didn’t let Heme copy it',
    })[state()];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.text());
      setState('done');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2000);
  };
  return (
    <button
      type="button"
      class={['sequence-copy', { 'sequence-copied': state() !== 'idle' }]}
      aria-label={label()}
      title={label()}
      onClick={() => void copy()}
    >
      <Icon name={state() === 'done' ? 'check' : state() === 'failed' ? 'close' : 'copy'} />
    </button>
  );
}

function Chunk(props: {
  chain: SequenceChain;
  chunk: number;
  layout: Layout;
  look: SequenceLook | null;
  found: Uint8Array;
  /** 1 for residues that are the same in the chain next to it. */
  identical: Uint8Array | null;
  letters: boolean;
}) {
  // Hundreds of residues read these.
  const letters = createMemo(() => props.letters);
  const places = createMemo(() => {
    const from = props.chunk * CHUNK;
    const size = Math.max(0, Math.min(CHUNK, props.chain.residues.length - from));
    return Array.from({ length: size }, (_, i) => from + i);
  });
  const at = (place: number) => ({
    left: `${props.layout.starts[place] ?? 0}px`,
    width: `${props.layout.widths[place] ?? 0}px`,
  });
  return (
    <>
      <svg class="sequence-structure" aria-hidden="true">
        <For each={['helix', 'strand', 'line', 'gap'] as const}>
          {(kind) => (
            <path
              class={`structure-${kind}`}
              d={outline(props.look?.secondary ?? '', props.layout, places())[kind]}
            />
          )}
        </For>
      </svg>
      <For each={places()}>
        {(place) => {
          const residue = () => props.chain.residues[place];
          return (
            <Show when={residue()}>
              {(one) => (
                <>
                  <Show when={isNumbered(props.chain, place)}>
                    <span class="sequence-number" aria-hidden="true" style={at(place)}>
                      {one().number}
                    </span>
                  </Show>
                  <span
                    class={[
                      'sequence-residue',
                      `residue-${one().kind}`,
                      {
                        'residue-selected': props.look?.selected[place] === 1,
                        'residue-found': props.found[place] === 1,
                        'residue-identical': props.identical?.[place] === 1,
                      },
                    ]}
                    data-number={one().number}
                    title={explain(one())}
                    style={{ ...at(place), color: colorFor(one(), props.look?.colors[place]) }}
                  >
                    {letters() && one().code ? one().code : one().name || one().code}
                  </span>
                </>
              )}
            </Show>
          );
        }}
      </For>
    </>
  );
}

function colorFor({ kind }: SequenceResidue, color: Rgb | undefined): string | undefined {
  return kind === 'missing' || color === undefined ? undefined : readable(color);
}

/** What the letters alone don't say. The status bar names the residue under the pointer. */
function explain({ kind, name, number, parent }: SequenceResidue): string | undefined {
  if (kind === 'missing') return `${name || 'Unknown'} ${number}: not seen in the experiment`;
  if (kind !== 'modified') return undefined;
  return `${name} ${number}: ${parent ? `modified ${parent}` : 'not a standard residue'}`;
}

/** A line through each stretch that only the other chain has. */
const dashes = (gaps: AlignedChain['gaps']) =>
  gaps.map(({ left, right }) => `M${left + 2} 0.5H${right - 2}`).join('');

const MIDDLE = 5;

/** Outlines for helices (bars), strands (arrows), loops (lines) and gaps (dashes). */
function outline(secondary: string, { starts, widths }: Layout, places: readonly number[]) {
  const paths = { helix: '', strand: '', line: '', gap: '' };
  const bar = (from: number, to: number, half: number) =>
    `M${from} ${MIDDLE - half}H${to}V${MIDDLE + half}H${from}Z`;
  for (const place of places) {
    const kind = secondary[place];
    const [from, to] = [starts[place]!, starts[place]! + widths[place]!];
    if (kind === 'H') paths.helix += bar(from, to, 4);
    else if (kind === 'S') {
      const isLast = secondary[place + 1] !== 'S';
      paths.strand += isLast
        ? `M${from} ${MIDDLE - 4.5}L${to} ${MIDDLE}L${from} ${MIDDLE + 4.5}Z`
        : bar(from, to, 2);
    } else if (kind === 'L') paths.line += bar(from, to, 0.5);
    else if (kind === '-') paths.gap += bar(from + 3, to - 3, 0.5);
  }
  return paths;
}

const BAR = { top: 5, height: 10 };

/** The whole chain at once, in the colours of the 3D view. */
function Bar(props: {
  chain: SequenceChain;
  layout: Layout;
  look: SequenceLook | null;
  found: readonly Range[];
}) {
  let canvas!: HTMLCanvasElement;
  createEffect(
    () => ({ chain: props.chain, layout: props.layout, look: props.look, found: props.found }),
    ({ chain, layout, look, found }) => {
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.ceil(layout.width * scale);
      canvas.height = 24 * scale;
      const context = canvas.getContext('2d');
      if (!context || !look) return;
      const style = getComputedStyle(canvas);
      const [faint, selected, match] = ['--text-ghost', '--selection', '--status-warn'].map((one) =>
        style.getPropertyValue(one),
      ) as [string, string, string];
      const { starts, widths } = layout;
      /** On whole pixels, or lines would show between the residues. */
      const fill = (color: string, from: number, to: number, top: number, height: number) => {
        const left = Math.round(starts[from]! * scale);
        const right = Math.round((starts[to]! + widths[to]!) * scale);
        context.fillStyle = color;
        context.fillRect(left, top * scale, Math.max(1, right - left), height * scale);
      };
      for (let i = 0; i < chain.polymer; i++) {
        const isMissing = chain.residues[i]!.kind === 'missing';
        if (isMissing) fill(faint, i, i, BAR.top + BAR.height / 2 - 0.5, 1);
        else fill(readable(look.colors[i]!), i, i, BAR.top, BAR.height);
        if (look.selected[i]) fill(selected, i, i, BAR.top + BAR.height + 1, 3);
      }
      for (const { from, to } of found) fill(match, from, to, BAR.top - 4, 3);
    },
  );
  const detail = () => {
    const { residues, polymer } = props.chain;
    const ligands = [...new Set(residues.slice(polymer).map(({ name }) => name))];
    const names = ligands.slice(0, 3).join(', ') + (ligands.length > 3 ? '…' : '');
    return [polymer > 0 && count(polymer, 'residue'), names].filter(Boolean).join(' · ');
  };
  return (
    <>
      <canvas ref={canvas} class="sequence-overview" style={{ width: `${props.layout.width}px` }} />
      <span class="sequence-detail" style={{ left: `${props.layout.width}px` }}>
        {detail()}
      </span>
    </>
  );
}
