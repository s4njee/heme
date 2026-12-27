import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js';
import type { SequenceChain } from '../engine';
import { expressionForResidues } from '../selection/residues';
import { value } from '../selection/pick';
import { useApp } from '../state/app';
import { selecting } from '../state/picking';
import {
  alignChains,
  type AlignedChain,
  findMotif,
  type Layout,
  layOut,
  layOutBar,
  motifFor,
  type Range,
  residueAt,
  type SequenceMode,
} from '../state/sequence';
import { IconButton } from './primitives/Button';
import { Icon } from './primitives/Icon';
import { SegmentedControl } from './primitives/SegmentedControl';
import { SequenceRow } from './SequenceRow';

const MODES = [
  { value: 'one', label: 'A' },
  { value: 'three', label: 'Ala' },
  { value: 'chains', label: 'Chains' },
] as const satisfies readonly { value: SequenceMode; label: string }[];
const ALIGNED = { value: 'aligned', label: 'Aligned' } as const;

const ROW_HEIGHT = 42;
const BAR_HEIGHT = 24;
/** What is written next to a bar. */
const DETAIL_WIDTH = 190;
/** Drawn beyond the edges, so that scrolling doesn't show them. */
const MARGIN = 200;
/** Pixels in each frame while a drag goes on past an edge. */
const FASTEST = 24;

export interface Row {
  readonly key: string;
  readonly object: string;
  readonly chain: SequenceChain;
  /** Next to the chain that it was aligned with, if that is what is shown. */
  readonly aligned?: AlignedChain;
}

interface Drag {
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/** The sequences of everything that is turned on, linked with the 3D view both ways. */
export function SequenceStrip() {
  const app = useApp();
  const [chosen, setMode] = createSignal<SequenceMode>('one');
  const [motif, setMotif] = createSignal('');
  const [scroll, setScroll] = createSignal({ x: 0, y: 0 });
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [drag, setDrag] = createSignal<Drag | null>(null);
  let body!: HTMLDivElement;

  const enabled = () => app.objects().filter((object) => object.enabled);
  /** The rows of what was aligned last, as long as both are turned on. */
  const aligned = createMemo((): Row[] => {
    const pair = app.comparison();
    const on = new Set(enabled().map(({ name }) => name));
    if (!pair || !on.has(pair.mobile) || !on.has(pair.target)) return [];
    const chainsOf = (name: string) => app.ask((engine) => engine.sequences(name)) ?? [];
    return alignChains(pair, chainsOf).map((one) => ({
      key: `${one.object}/${one.chain.id}`,
      object: one.object,
      chain: one.chain,
      aligned: one,
    }));
  });
  const mode = createMemo(() =>
    chosen() === 'aligned' && aligned().length === 0 ? 'one' : chosen(),
  );
  createEffect(
    () => app.comparison()?.result,
    (result) => {
      if (result) setMode('aligned');
    },
  );
  const listed = createMemo<Row[]>(() =>
    enabled().flatMap(({ name }) =>
      (app.ask((engine) => engine.sequences(name)) ?? []).map((chain) => ({
        key: `${name}/${chain.id}`,
        object: name,
        chain,
      })),
    ),
  );
  const rows = () => (mode() === 'aligned' ? aligned() : listed());
  const several = createMemo(() => enabled().length > 1);
  const labelWidth = () => (several() ? 124 : 68);
  const rowHeight = () => (mode() === 'chains' ? BAR_HEIGHT : ROW_HEIGHT);

  const known = { one: new WeakMap<object, Layout>(), three: new WeakMap<object, Layout>() };
  const longest = createMemo(() => rows().reduce((most, r) => Math.max(most, r.chain.polymer), 0));
  const layoutOf = ({ chain, aligned: pair }: Row): Layout => {
    if (pair) return pair.layout;
    const how = mode();
    if (how === 'aligned') return layOut(chain, 'one');
    if (how === 'chains') {
      const room = Math.max(80, size().width - labelWidth() - DETAIL_WIDTH);
      return layOutBar(chain, longest(), room);
    }
    let layout = known[how].get(chain);
    if (!layout) known[how].set(chain, (layout = layOut(chain, how)));
    return layout;
  };
  const width = createMemo(() => {
    if (mode() === 'chains') return size().width;
    let widest = 0;
    for (const row of rows()) widest = Math.max(widest, layoutOf(row).width);
    return labelWidth() + widest + 16;
  });
  const visible = createMemo(() => {
    const first = Math.max(0, Math.floor(scroll().y / rowHeight()) - 1);
    const last = Math.ceil((scroll().y + size().height) / rowHeight()) + 1;
    return rows()
      .slice(first, last)
      .map((row, i) => ({ row, place: first + i }));
  });
  const shown = createMemo((): Range => {
    const from = scroll().x - MARGIN;
    return { from, to: scroll().x + size().width + MARGIN };
  });

  /** What is at the left edge stays there. */
  const changeMode = (next: SequenceMode) => {
    const row = rows()[Math.floor(body.scrollTop / rowHeight())];
    const place = row && mode() !== 'chains' ? residueAt(layoutOf(row), body.scrollLeft, true) : 0;
    setMode(next);
    if (!row || place <= 0) return;
    requestAnimationFrame(() => {
      const now = rows().find(({ key }) => key === row.key);
      if (now) body.scrollLeft = layoutOf(now).starts[place] ?? 0;
    });
  };

  // ── Finding a motif ────────────────────────────────────────────────────
  const found = createMemo((): ReadonlyMap<string, readonly Range[]> | null => {
    if (!motif().trim()) return new Map();
    const pattern = motifFor(motif());
    if (!pattern) return null;
    return new Map(rows().map(({ key, chain }) => [key, findMotif(chain, pattern)]));
  });
  const matches = () => [...(found()?.values() ?? [])].reduce((sum, all) => sum + all.length, 0);
  const result = () => {
    if (!motif().trim()) return '';
    if (!found()) return 'Not a complete pattern';
    if (matches() === 0) return 'No matches';
    return matches() === 1 ? '1 match' : `${matches().toLocaleString('en-US')} matches`;
  };
  const selectFound = () => {
    const parts = rows().flatMap(({ key, object, chain }) => {
      const places = (found()?.get(key) ?? []).flatMap(({ from, to }) => span(from, to));
      return expressionForResidues(object, chain, places) ?? [];
    });
    if (parts.length === 0) return;
    const selection =
      parts.length === 1 ? parts[0]! : parts.map((part) => `(${part})`).join(' or ');
    select(selection, false, false);
  };

  // ── Selecting ──────────────────────────────────────────────────────────
  const select = (selection: string, extend: boolean, selected: boolean) => {
    const view = app.view();
    if (view) void app.do(selecting(selection, { extend, selected }, view, app.selections()));
  };
  const isSelected = ({ object, chain }: Row, place: number) =>
    app.ask((engine) => engine.sequenceLook(object, chain.id))?.selected[place] === 1;
  const selectChain = ({ object, chain }: Row, extend: boolean) =>
    select(
      `${object} and chain ${value(chain.id)}`,
      extend,
      isSelected({ object, chain, key: '' }, 0),
    );

  const pointAt = (event: { clientX: number; clientY: number }, nearest = false) => {
    const box = body.getBoundingClientRect();
    const row = rows()[Math.floor((event.clientY - box.top + body.scrollTop) / rowHeight())];
    const x = event.clientX - box.left + body.scrollLeft - labelWidth();
    const overLabel = event.clientX - box.left < labelWidth();
    if (!row || overLabel) return null;
    return { row, place: residueAt(layoutOf(row), x, nearest) };
  };

  let pointed = '';
  const point = (row: Row | null, place: number) => {
    const residue = row?.chain.residues[place];
    const at =
      row && residue && residue.start >= 0 ? { object: row.object, atom: residue.start } : null;
    const key = at ? `${at.object}/${at.atom}` : '';
    if (key === pointed) return;
    pointed = key;
    app.navigate((engine) => engine.point(at));
  };

  const finish = (row: Row, from: number, to: number, extend: boolean) => {
    // In the overview residues are narrower than a pixel, so a click means the chain.
    if (mode() === 'chains' && from === to) return selectChain(row, extend);
    const [first, last] = [Math.min(from, to), Math.max(from, to)];
    const selection = expressionForResidues(row.object, row.chain, span(first, last));
    if (selection) select(selection, extend, from === to && isSelected(row, from));
  };

  const press = (event: PointerEvent) => {
    // A finger scrolls, and taps.
    if (event.button !== 0 || event.ctrlKey || event.pointerType === 'touch') return;
    const at = pointAt(event);
    if (!at) return;
    const { row, place } = at;
    if (place < 0) {
      if (!event.shiftKey && app.selections().some(({ active }) => active)) {
        void app.do({ name: 'deselect', args: {} });
      }
      return;
    }
    event.preventDefault();
    const layout = layoutOf(row);
    let last = { x: event.clientX };
    let to = place;
    let frame = 0;
    const update = () => {
      const x = last.x - body.getBoundingClientRect().left + body.scrollLeft - labelWidth();
      to = residueAt(layout, x, true);
      setDrag({ key: row.key, from: place, to });
      point(row, to);
    };
    const follow = () => {
      const box = body.getBoundingClientRect();
      const beyond =
        Math.min(0, last.x - box.left - labelWidth()) + Math.max(0, last.x - box.right);
      if (beyond !== 0) {
        body.scrollLeft += Math.max(-FASTEST, Math.min(FASTEST, beyond));
        update();
      }
      frame = requestAnimationFrame(follow);
    };
    const move = (next: PointerEvent) => {
      last = { x: next.clientX };
      update();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', stop);
      setDrag(null);
    };
    const release = (up: PointerEvent) => {
      stop();
      finish(row, place, to, up.shiftKey);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', stop);
    setDrag({ key: row.key, from: place, to: place });
    frame = requestAnimationFrame(follow);
  };

  // ── Following the 3D view ──────────────────────────────────────────────
  const reveal = (place: number, x: number, how: Layout, at: number) => {
    const top = place * rowHeight();
    if (top < body.scrollTop || top + rowHeight() > body.scrollTop + body.clientHeight) {
      body.scrollTop = top - (body.clientHeight - rowHeight()) / 2;
    }
    const room = body.clientWidth - labelWidth();
    if (x < body.scrollLeft || x + (how.widths[at] ?? 0) > body.scrollLeft + room) {
      body.scrollLeft = x - room / 3;
    }
  };
  /** Whether any of `places` of the row can be seen without scrolling. */
  const inView = (row: number, layout: Layout, isOne: (place: number) => boolean): boolean => {
    const top = row * rowHeight();
    if (top < body.scrollTop || top + rowHeight() > body.scrollTop + body.clientHeight)
      return false;
    const room = body.clientWidth - labelWidth();
    const first = residueAt(layout, body.scrollLeft, true);
    const last = residueAt(layout, body.scrollLeft + room, true);
    for (let i = Math.max(0, first); i <= last; i++) if (isOne(i)) return true;
    return false;
  };

  createEffect(
    () => {
      const active = app.selections().find((selection) => selection.active);
      if (!active || active.atoms === 0) return '';
      for (const row of rows()) {
        const look = app.ask((engine) => engine.sequenceLook(row.object, row.chain.id));
        const first = look?.selected.indexOf(1) ?? -1;
        if (first >= 0) return `${row.key}/${first}`;
      }
      return '';
    },
    // Only a new selection is worth moving for, so the rest is read as it happens to be.
    (first) => untrack(() => showSelected(first)),
  );
  const showSelected = (first: string) => {
    if (!first || mode() === 'chains') return;
    const all = rows();
    const seen = all.some((row, place) => {
      if ((place + 1) * rowHeight() <= body.scrollTop) return false;
      if (place * rowHeight() >= body.scrollTop + body.clientHeight) return false;
      const look = app.ask((engine) => engine.sequenceLook(row.object, row.chain.id));
      return !!look && inView(place, layoutOf(row), (i) => look.selected[i] === 1);
    });
    if (seen) return;
    const cut = first.lastIndexOf('/');
    const place = all.findIndex(({ key }) => key === first.slice(0, cut));
    const at = Number(first.slice(cut + 1));
    if (place < 0) return;
    const layout = layoutOf(all[place]!);
    reveal(place, layout.starts[at]!, layout, at);
  };
  createEffect(found, (now) => untrack(() => showFound(now)));
  const showFound = (now: ReadonlyMap<string, readonly Range[]> | null) => {
    if (!now || mode() === 'chains') return;
    const all = rows();
    const place = all.findIndex(({ key }) => (now.get(key)?.length ?? 0) > 0);
    if (place < 0) return;
    const seen = all.some((row, i) => {
      const ranges = now.get(row.key) ?? [];
      return (
        ranges.length > 0 &&
        inView(i, layoutOf(row), (at) => ranges.some(({ from, to }) => from <= at && at <= to))
      );
    });
    if (seen) return;
    const layout = layoutOf(all[place]!);
    const { from } = now.get(all[place]!.key)![0]!;
    reveal(place, layout.starts[from]!, layout, from);
  };

  onSettled(() => {
    const measure = () => setSize({ width: body.clientWidth, height: body.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    measure();
    return () => {
      observer.disconnect();
      point(null, -1);
    };
  });

  return (
    <section class="sequence" aria-label="Sequence">
      <div class="sequence-bar">
        <SegmentedControl
          label="Show the sequence as"
          options={aligned().length > 0 ? [...MODES, ALIGNED] : MODES}
          value={mode()}
          onChange={changeMode}
        />
        <Show when={mode() === 'aligned'}>
          <span class="sequence-key">Shaded: the same in both</span>
        </Show>
        <form
          class="sequence-find"
          onSubmit={(event) => {
            event.preventDefault();
            selectFound();
          }}
        >
          <Icon name="search" />
          <input
            type="text"
            aria-label="Find in the sequence"
            placeholder="Find a motif, such as N[^P][ST]"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            value={motif()}
            onInput={(event) => setMotif(event.currentTarget.value)}
            onKeyDown={(event) => event.key === 'Escape' && setMotif('')}
          />
          <span class="sequence-result" role="status">
            {result()}
          </span>
          <Show when={matches() > 0}>
            <button type="submit" class="sequence-select">
              Select
            </button>
          </Show>
        </form>
        <IconButton
          icon="close"
          label="Close sequence"
          onClick={() => void app.do({ name: 'set', args: { name: 'seq_view', value: 'off' } })}
        />
      </div>
      <div
        ref={body}
        class="sequence-body"
        tabindex={0}
        role="group"
        aria-label="Chains"
        onScroll={() => {
          setScroll({ x: body.scrollLeft, y: body.scrollTop });
          // Something else is under the pointer now, which hasn't moved.
          if (!drag()) point(null, -1);
        }}
        onPointerDown={press}
        onPointerMove={(event) => {
          if (drag()) return;
          const at = pointAt(event);
          point(at?.row ?? null, at?.place ?? -1);
        }}
        onPointerLeave={() => !drag() && point(null, -1)}
        onClick={(event) => {
          if ((event as unknown as PointerEvent).pointerType !== 'touch') return;
          const at = pointAt(event);
          if (at && at.place >= 0) finish(at.row, at.place, at.place, false);
        }}
        onDblClick={(event) => {
          const at = pointAt(event);
          const selection =
            at && at.place >= 0 && expressionForResidues(at.row.object, at.row.chain, [at.place]);
          if (selection) void app.do({ name: 'center', args: { selection } });
        }}
      >
        <div
          class="sequence-rows"
          style={{ width: `${width()}px`, height: `${rows().length * rowHeight()}px` }}
        >
          <For each={visible()} keyed={({ row }) => row.key}>
            {(one) => (
              <SequenceRow
                row={one().row}
                top={one().place * rowHeight()}
                height={rowHeight()}
                labelWidth={labelWidth()}
                several={several()}
                mode={mode()}
                layout={layoutOf(one().row)}
                shown={shown()}
                found={found()?.get(one().row.key) ?? []}
                drag={drag()?.key === one().row.key ? drag() : null}
                onSelectChain={(extend) => selectChain(one().row, extend)}
              />
            )}
          </For>
        </div>
      </div>
    </section>
  );
}

function span(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
