import { createMemo, createSignal, For, Show } from 'solid-js';
import { LABEL, placeResidues } from '../../analysis/ligand-diagram';
import { describeResidue, titled } from '../../analysis/names';
import type { FlatDrawing, InteractionKind, LigandDiagram } from '../../engine';
import { toHex } from '../../engine/color';
import { INTERACTION_NAMES } from '../../engine/interactions';
import { isAt, selectResidues } from '../../state/analysis';
import { useApp } from '../../state/app';
import { Figure } from './Figure';
import { FONT, useInk } from './ink';

type Point = readonly [x: number, y: number];

const WIDTH = 348;
const MARGIN = 8;
/** Of a bond, at most: small ligands would look huge. */
const LARGEST = 30;
/** Too small to read, below this. The drawing gets higher than wide instead. */
const HIGHEST = 460;
/** Between the lines of a double bond, where a bond is 1 long. */
const APART = 0.17;

/** On dark and on light. */
export const ELEMENTS: Readonly<Record<string, readonly [string, string]>> = {
  N: ['#8f9dff', '#2b3fd0'],
  O: ['#ff7a72', '#c4231b'],
  S: ['#ffd24a', '#8f6a00'],
  P: ['#ffb454', '#a65a00'],
  F: ['#8ee07f', '#2b7d1d'],
  Cl: ['#8ee07f', '#2b7d1d'],
  Br: ['#e59a7a', '#8c3d1d'],
  I: ['#d79be8', '#7a2b91'],
  Fe: ['#ffa066', '#a84a08'],
};

/** A ligand laid flat, with the residues that hold it around it (E10-S3). */
export function LigandDrawing(props: { diagram: LigandDiagram; title: string }) {
  const app = useApp();
  const ink = useInk();
  const [near, setNear] = createSignal<number | null>(null);

  const colorOf = (wanted: InteractionKind) =>
    toHex(
      app
        .interactions()
        .flatMap(({ kinds }) => kinds)
        .find(({ kind }) => kind === wanted)?.color ?? 0x888888,
    );
  const shown = (kind: InteractionKind) =>
    app
      .interactions()
      .some((set) => set.kinds.some((one) => one.kind === kind && one.shown && one.count > 0));
  const placed = createMemo(() => placeResidues(props.diagram));
  const labels = createMemo(() =>
    placed().residues.map((label) => ({ ...label, one: props.diagram.residues[label.residue]! })),
  );
  const links = createMemo(() =>
    placed().links.map(({ link, from, to }) => {
      const { kind, distance, atoms } = props.diagram.links[link]!;
      return { kind, distance, several: atoms.length > 1, from, to };
    }),
  );
  const frame = createMemo(() => {
    const { min, max } = placed().box;
    const [wide, high] = [max[0] - min[0], max[1] - min[1]];
    const scale = Math.min(LARGEST, (WIDTH - 2 * MARGIN) / wide, (HIGHEST - 2 * MARGIN) / high);
    const left = (WIDTH - wide * scale) / 2;
    const [west, north] = [min[0], max[1]];
    return {
      scale,
      height: high * scale + 2 * MARGIN,
      x: (across: number) => left + (across - west) * scale,
      y: (up: number) => MARGIN + (north - up) * scale,
    };
  });
  const light = () => ink().surface === '#ffffff';
  const elementColor = (element: string) => ELEMENTS[element]?.[light() ? 1 : 0] ?? ink().text;
  const fontSize = () => Math.max(7, Math.min(12, frame().scale * 0.5));
  const x = (at: Point) => frame().x(at[0]);
  const y = (at: Point) => frame().y(at[1]);
  const marked = () => {
    const at = near();
    if (at !== null) return at;
    const residue = props.diagram.residues.findIndex((one) => isAt(one, app.hover()));
    return residue < 0 ? null : residue;
  };
  const tip = () => {
    const at = near();
    const place = at === null ? null : placed().residues.find(({ residue }) => residue === at);
    if (!place) return null;
    const one = props.diagram.residues[place.residue]!;
    const own = props.diagram.links.filter(({ residue }) => residue === place.residue);
    return {
      x: frame().x(place.at[0]),
      y: frame().y(place.at[1]) + frame().scale * LABEL.y,
      lines: [
        describeResidue(one),
        ...own.map(({ kind, distance }) => `${INTERACTION_NAMES[kind]}, ${distance.toFixed(1)} Å`),
      ],
    };
  };
  const point = (at: number | null) => {
    setNear(at);
    const residue = at === null ? null : props.diagram.residues[at]!;
    app.navigate((engine) => engine.point(residue));
  };

  return (
    <Figure
      label={`Flat drawing of ${props.title} with ${placed().residues.length} residues around it`}
      width={WIDTH}
      height={Math.round(frame().height)}
      name="ligand"
      tip={tip()}
    >
      <For each={links()}>
        {({ kind, distance, several, from, to }) => (
          <Show when={shown(kind)}>
            <path
              d={`M${x(from)} ${y(from)}L${x(to)} ${y(to)}`}
              stroke={colorOf(kind)}
              stroke-width={kind === 'hydrophobic' ? 1 : 1.75}
              stroke-dasharray={kind === 'hydrophobic' ? '2 3' : '5 3'}
            />
            <Show when={several}>
              <circle cx={x(from)} cy={y(from)} r={frame().scale * 0.12} fill={colorOf(kind)} />
            </Show>
            <Show when={kind !== 'hydrophobic'}>
              <Halo
                x={(x(from) + x(to)) / 2}
                y={(y(from) + y(to)) / 2}
                size={fontSize() * 0.9}
                color={ink().muted}
              >
                {distance.toFixed(1)}
              </Halo>
            </Show>
          </Show>
        )}
      </For>

      <For each={props.diagram.bonds}>
        {({ a, b, order, aromatic }) => (
          <path
            d={bondPath(props.diagram, a, b, order)
              .map(([from, to]) => `M${x(from)} ${y(from)}L${x(to)} ${y(to)}`)
              .join('')}
            stroke={ink().text}
            stroke-width={aromatic || order <= 3 ? 1.5 : 1}
            stroke-linecap="round"
          />
        )}
      </For>
      <For each={props.diagram.atoms}>
        {({ element, at, charge, name }) => (
          <Show when={element !== 'C' || charge !== 0}>
            <Halo
              x={x(at)}
              y={y(at)}
              size={fontSize()}
              color={elementColor(element)}
              title={name}
              strong
            >
              {element + signOf(charge)}
            </Halo>
          </Show>
        )}
      </For>

      <For each={labels()}>
        {({ residue, at, one }) => (
          <g
            class="plot-mark"
            onPointerEnter={() => point(residue)}
            onPointerLeave={() => point(null)}
            onClick={() => void app.do(selectResidues([one]))}
          >
            <rect
              x={x(at) - frame().scale * LABEL.x}
              y={y(at) - frame().scale * LABEL.y}
              width={2 * frame().scale * LABEL.x}
              height={2 * frame().scale * LABEL.y}
              rx="4"
              fill={ink().surface}
              stroke={marked() === residue ? ink().text : ink().axis}
            />
            <text
              x={x(at)}
              y={y(at) + fontSize() * 0.35}
              text-anchor="middle"
              font-family={FONT}
              font-size={String(fontSize())}
              fill={ink().text}
            >
              {`${titled(one.residueName)} ${one.residueNumber}`}
            </text>
          </g>
        )}
      </For>
    </Figure>
  );
}

/** Text that hides the lines behind it. */
export function Halo(props: {
  x: number;
  y: number;
  size: number;
  color: string;
  title?: string;
  strong?: boolean;
  children: string;
}) {
  const ink = useInk();
  return (
    <text
      x={props.x}
      y={props.y + props.size * 0.36}
      text-anchor="middle"
      font-family={FONT}
      font-size={String(props.size)}
      font-weight={props.strong ? 600 : 400}
      fill={props.color}
      stroke={ink().surface}
      stroke-width={props.size * 0.4}
      stroke-linejoin="round"
      paint-order="stroke"
    >
      <Show when={props.title}>
        <title>{props.title}</title>
      </Show>
      {props.children}
    </text>
  );
}

export type Line = readonly [from: Point, to: Point];

/** One line, or two or three side by side. In a ring the second one is inside, and shorter. */
export function bondPath(
  { atoms, rings }: FlatDrawing,
  a: number,
  b: number,
  order: number,
): Line[] {
  const [from, to] = [atoms[a]!.at, atoms[b]!.at];
  if (order < 2) return [[from, to]];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const across = [(from[1] - to[1]) / length, (to[0] - from[0]) / length] as const;
  const beside = (far: number, cut: number): Line => {
    const move = (at: readonly [number, number], other: readonly [number, number]) =>
      [
        at[0] + across[0] * far + (other[0] - at[0]) * cut,
        at[1] + across[1] * far + (other[1] - at[1]) * cut,
      ] as const;
    return [move(from, to), move(to, from)];
  };
  const ring = rings
    .filter((one) => one.includes(a) && one.includes(b))
    .sort((one, other) => one.length - other.length)[0];
  if (ring && order === 2) {
    const center = ring.reduce<Point>(
      ([x, y], atom) => [
        x + atoms[atom]!.at[0] / ring.length,
        y + atoms[atom]!.at[1] / ring.length,
      ],
      [0, 0],
    );
    const side = (center[0] - from[0]) * across[0] + (center[1] - from[1]) * across[1];
    return [[from, to], beside(APART * Math.sign(side || 1), 0.14)];
  }
  const sides = [beside(APART / 2, 0), beside(-APART / 2, 0)];
  return order === 2 ? sides : [[from, to], beside(APART, 0), beside(-APART, 0)];
}

export const signOf = (charge: number) =>
  charge === 0 ? '' : `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}`;
