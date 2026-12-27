import { createMemo, createSignal, For, Show } from 'solid-js';
import { describeResidue } from '../../analysis/names';
import type { TableName } from '../../analysis/tables';
import { numberedPlaces, ticks } from '../../analysis/ticks';
import type { ResidueRef } from '../../engine';
import { isAt, selectResidues } from '../../state/analysis';
import { useApp } from '../../state/app';
import { Figure } from './Figure';
import { FONT, useInk } from './ink';

export interface Valued {
  readonly residue: ResidueRef;
  readonly value: number;
}

const WIDTH = 348;
const LEFT = 34;
const RIGHT = 8;
const ACROSS = WIDTH - LEFT - RIGHT;
const TITLE = 20;
const PLOT = 72;
const NUMBERS = 20;
const ROW = TITLE + PLOT + NUMBERS + 8;
/** Longer scrolling than this helps nobody. */
const MOST_CHAINS = 24;

/** A value along each chain, one plot under the other with the same scale (E10-S10, E10-S7). */
export function Profile(props: {
  label: string;
  name: string;
  table: { readonly table: TableName; readonly selection: string };
  values: readonly Valued[];
  /** The highest that there can be, if there is such a thing. */
  most?: number;
  format: (value: number) => string;
  /** Values that mean something. */
  marks?: readonly { readonly value: number; readonly label: string }[];
}) {
  const app = useApp();
  const ink = useInk();
  const [near, setNear] = createSignal<{ row: number; place: number } | null>(null);

  const chains = createMemo(() => {
    const byChain = new Map<string, Valued[]>();
    for (const one of props.values) {
      const { object, copy, chain } = one.residue;
      const key = JSON.stringify([object, copy, chain]);
      const list = byChain.get(key);
      if (list) list.push(one);
      else byChain.set(key, [one]);
    }
    return [...byChain.values()].slice(0, MOST_CHAINS);
  });
  const several = () => new Set(props.values.map(({ residue }) => residue.object)).size > 1;
  const top = createMemo(() => {
    const highest = props.values.reduce((most, { value }) => Math.max(most, value), 0);
    return (
      props.most ??
      (ticks(0, highest * 1.05 || 1, 4).at(-1)! < highest ? highest * 1.05 : highest || 1)
    );
  });
  // The longest chain takes all the room, so that a residue is as wide in each.
  const longest = () => Math.max(2, ...chains().map((chain) => chain.length));
  const toX = (place: number) => LEFT + ((place + 0.5) / longest()) * ACROSS;
  const toY = (row: number, value: number) =>
    row * ROW + TITLE + PLOT * (1 - Math.min(value, top()) / top());

  const marked = createMemo(() => {
    const here = near();
    if (here) return here;
    const atom = app.hover();
    if (!atom) return null;
    for (const [row, chain] of chains().entries()) {
      const place = chain.findIndex(({ residue }) => isAt(residue, atom));
      if (place >= 0) return { row, place };
    }
    return null;
  });
  const tip = () => {
    const at = marked();
    const one = at && chains()[at.row]?.[at.place];
    if (!one) return null;
    return {
      x: toX(at.place),
      y: toY(at.row, one.value),
      lines: [props.format(one.value), describeResidue(one.residue, several())],
    };
  };
  const follow = (event: PointerEvent & { currentTarget: SVGRectElement }) => {
    const { left, top: above, width, height } = event.currentTarget.getBoundingClientRect();
    const row = Math.floor(((event.clientY - above) / height) * chains().length);
    const chain = chains()[Math.min(Math.max(row, 0), chains().length - 1)];
    if (!chain) return;
    const place = Math.floor(((event.clientX - left) / width) * longest());
    const at = {
      row: chains().indexOf(chain),
      place: Math.max(0, Math.min(place, chain.length - 1)),
    };
    const now = near();
    if (now && now.row === at.row && now.place === at.place) return;
    setNear(at);
    app.navigate((engine) => engine.point(chain[at.place]!.residue));
  };
  const leave = () => {
    setNear(null);
    app.navigate((engine) => engine.point(null));
  };

  return (
    <Figure
      label={props.label}
      width={WIDTH}
      height={chains().length * ROW}
      name={props.name}
      table={props.table}
      tip={tip()}
    >
      <For each={chains()}>
        {(chain, row) => {
          const y = () => row() * ROW;
          const { object, copy, chain: id } = chain[0]!.residue;
          const title = () =>
            [several() && object, id && `Chain ${id}`, copy !== null && `copy ${copy}`]
              .filter(Boolean)
              .join(', ');
          return (
            <g font-family={FONT} font-size="11" fill={ink().muted}>
              <text x={LEFT} y={y() + 13} font-size="12" fill={ink().text}>
                {title() || object}
              </text>
              <For each={ticks(0, top(), 4)}>
                {(value) => (
                  <>
                    <path
                      d={`M${LEFT} ${toY(row(), value)}h${ACROSS}`}
                      stroke={value === 0 ? ink().axis : ink().grid}
                    />
                    <text x={LEFT - 6} y={toY(row(), value) + 4} text-anchor="end">
                      {String(value)}
                    </text>
                  </>
                )}
              </For>
              <For each={props.marks ?? []}>
                {({ value, label }) => (
                  <>
                    <path
                      d={`M${LEFT} ${toY(row(), value)}h${ACROSS}`}
                      stroke={ink().muted}
                      stroke-width="1"
                      stroke-dasharray="4 3"
                    />
                    <Show when={row() === 0}>
                      <text x={WIDTH - RIGHT} y={13} text-anchor="end">
                        {label}
                      </text>
                    </Show>
                  </>
                )}
              </For>
              <path
                d={line(
                  chain,
                  (place) => toX(place),
                  (value) => toY(row(), value),
                )}
                fill="none"
                stroke={ink().data}
                stroke-width="1.5"
                stroke-linejoin="round"
              />
              <For
                each={numberedPlaces(
                  chain.map(({ residue }) => residue.residueNumber),
                  Math.max(2, (7 * chain.length) / longest()),
                )}
              >
                {(place) => (
                  <text x={toX(place)} y={y() + TITLE + PLOT + 14} text-anchor="middle">
                    {chain[place]!.residue.residueNumber.replace('-', '−')}
                  </text>
                )}
              </For>
            </g>
          );
        }}
      </For>
      <Show when={tip()}>
        {(at) => (
          <g data-live>
            <path
              d={`M${at().x} ${marked()!.row * ROW + TITLE}v${PLOT}`}
              stroke={ink().muted}
              stroke-width="1"
            />
            <circle
              cx={at().x}
              cy={at().y}
              r="4"
              fill={ink().data}
              stroke={ink().surface}
              stroke-width="2"
            />
          </g>
        )}
      </Show>
      <rect
        data-live
        class="plot-area"
        x={LEFT}
        y={0}
        width={ACROSS}
        height={chains().length * ROW}
        fill="transparent"
        onPointerMove={follow}
        onPointerLeave={leave}
        onClick={() => {
          const at = near();
          const one = at && chains()[at.row]?.[at.place];
          if (one) void app.do(selectResidues([one.residue]));
        }}
      />
    </Figure>
  );
}

/** Broken where residues weren't seen. */
function line(
  chain: readonly Valued[],
  toX: (place: number) => number,
  toY: (value: number) => number,
): string {
  let path = '';
  let before = NaN;
  chain.forEach(({ residue, value }, place) => {
    const number = parseInt(residue.residueNumber, 10);
    const goesOn = number - before <= 1 && number >= before;
    // A residue on its own is still a dot.
    const start = `M${(toX(place) - 0.5).toFixed(1)} ${toY(value).toFixed(1)}h0.5`;
    path += goesOn ? `L${toX(place).toFixed(1)} ${toY(value).toFixed(1)}` : start;
    before = number;
  });
  return path;
}
