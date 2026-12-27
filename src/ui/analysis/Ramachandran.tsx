import { createMemo, createSignal, For, Show } from 'solid-js';
import { outline } from '../../analysis/contours';
import { describeResidue, shortResidue } from '../../analysis/names';
import { type Region, regionOf, regionsFor, SIZE, STEP } from '../../analysis/ramachandran';
import type { TorsionClass, Torsions } from '../../engine';
import { isAt, selectResidues } from '../../state/analysis';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { ask } from './asked';
import { Figure } from './Figure';
import { FONT, type Ink, useInk } from './ink';
import { ResidueTable } from './ResidueTable';
import { Term } from '../learn/Term';

const KINDS = [
  { value: 'all', label: 'All' },
  { value: 'general', label: 'General' },
  { value: 'glycine', label: 'Gly' },
  { value: 'proline', label: 'Pro' },
  { value: 'pre_proline', label: 'Pre-Pro' },
] as const satisfies readonly { value: TorsionClass | 'all'; label: string }[];
type Kind = (typeof KINDS)[number]['value'];

const SIDE = 296;
const LEFT = 40;
const TOP = 10;
const WIDTH = LEFT + SIDE + 12;
const HEIGHT = TOP + SIDE + 38;
const AXIS = [-180, -90, 0, 90, 180];
/** How near the pointer has to be to a point. */
const REACH = 14;

const toX = (phi: number) => LEFT + ((phi + 180) / 360) * SIDE;
const toY = (psi: number) => TOP + ((180 - psi) / 360) * SIDE;

const paths = new Map<TorsionClass, { least: string; usual: string }>();
function pathsFor(kind: TorsionClass) {
  let known = paths.get(kind);
  if (!known) {
    const { least, usual } = regionsFor(kind);
    const draw = (field: Float32Array) =>
      outline(
        field,
        SIZE,
        (x) => toX(x * STEP - 180),
        (y) => toY(y * STEP - 180),
      );
    paths.set(kind, (known = { least: draw(least), usual: draw(usual) }));
  }
  return known;
}

interface Dot {
  readonly at: Torsions;
  readonly region: Region;
  readonly x: number;
  readonly y: number;
}
const ORDER: readonly Region[] = ['allowed', 'borderline', 'outlier'];
const NAMES: Readonly<Record<Region, string>> = {
  allowed: 'Allowed',
  borderline: 'Borderline',
  outlier: 'Outlier',
};

/** How the backbone turns at each residue, over the angles at which nothing clashes (E10-S4). */
export function Ramachandran(props: { selection: string }) {
  const app = useApp();
  const ink = useInk();
  const [kind, setKind] = createSignal<Kind>('all');
  const [near, setNear] = createSignal<Dot | null>(null);

  const found = createMemo(() => ask(app, (engine) => engine.torsions(props.selection)));
  const dots = createMemo<Dot[]>(() =>
    (found().value ?? [])
      .filter((one) => kind() === 'all' || one.class === kind())
      .map((at) => ({
        at,
        region: regionOf(at.class, at.phi, at.psi),
        x: toX(at.phi),
        y: toY(at.psi),
      }))
      // What stands out is drawn last, over the others.
      .sort((a, b) => ORDER.indexOf(a.region) - ORDER.indexOf(b.region)),
  );
  const number = (region: Region) => dots().filter((dot) => dot.region === region).length;
  const areas = () => {
    const shown = kind();
    return pathsFor(shown === 'all' ? 'general' : shown);
  };
  const size = () => (dots().length > 300 ? 3 : 4);
  const marked = () => near() ?? dots().find(({ at }) => isAt(at, app.hover())) ?? null;

  const follow = (event: PointerEvent & { currentTarget: SVGRectElement }) => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const x = LEFT + ((event.clientX - left) / width) * SIDE;
    const y = TOP + ((event.clientY - top) / height) * SIDE;
    let best: Dot | null = null;
    let least = REACH;
    for (const dot of dots()) {
      const far = Math.hypot(dot.x - x, dot.y - y);
      if (far <= least) [best, least] = [dot, far];
    }
    if (best === near()) return;
    setNear(best);
    app.navigate((engine) => engine.point(best && best.at));
  };
  const leave = () => {
    setNear(null);
    app.navigate((engine) => engine.point(null));
  };

  return (
    <>
      <SegmentedControl label="Residues" options={KINDS} value={kind()} onChange={setKind} />
      <Show
        when={dots().length > 0}
        fallback={
          <p>{found().problem || 'φ and ψ need a residue of a protein between two others.'}</p>
        }
      >
        <Figure
          label={`Ramachandran plot of ${count(dots().length, 'residue')}, ${count(number('outlier'), 'outlier')}`}
          width={WIDTH}
          height={HEIGHT}
          name="ramachandran"
          table={{ table: 'torsions', selection: props.selection }}
          tip={tipFor(marked())}
          legend={
            <ul class="figure-legend">
              <For each={ORDER}>
                {(region) => (
                  <li>
                    <svg viewBox="-6 -6 12 12" aria-hidden="true">
                      <Marker region={region} x={0} y={0} size={4} ink={ink()} />
                    </svg>
                    {`${NAMES[region]} ${number(region)}`}
                  </li>
                )}
              </For>
            </ul>
          }
        >
          <path d={areas().least} fill={ink().areas[0]} fill-rule="evenodd" />
          <path d={areas().usual} fill={ink().areas[1]} fill-rule="evenodd" />
          <For each={AXIS}>
            {(angle) => (
              <g font-family={FONT} font-size="11" fill={ink().muted}>
                <path
                  d={`M${toX(angle)} ${TOP}v${SIDE}M${LEFT} ${toY(angle)}h${SIDE}`}
                  stroke={Math.abs(angle) === 180 ? ink().axis : ink().grid}
                  fill="none"
                />
                <text x={toX(angle)} y={TOP + SIDE + 15} text-anchor="middle">
                  {minus(angle)}
                </text>
                <text x={LEFT - 6} y={toY(angle) + 4} text-anchor="end">
                  {minus(angle)}
                </text>
              </g>
            )}
          </For>
          <g font-family={FONT} font-size="12" fill={ink().text}>
            <text x={LEFT + SIDE / 2} y={HEIGHT - 6} text-anchor="middle">
              φ (°)
            </text>
            <text x={10} y={TOP + SIDE * 0.375} text-anchor="middle">
              ψ
            </text>
          </g>
          <For each={dots()}>
            {(dot) => <Marker region={dot.region} x={dot.x} y={dot.y} size={size()} ink={ink()} />}
          </For>
          <Show when={marked()}>
            {(dot) => (
              <circle
                data-live
                cx={dot().x}
                cy={dot().y}
                r="8"
                fill="none"
                stroke={ink().text}
                stroke-width="2"
              />
            )}
          </Show>
          <rect
            data-live
            class="plot-area"
            x={LEFT}
            y={TOP}
            width={SIDE}
            height={SIDE}
            fill="transparent"
            onPointerMove={follow}
            onPointerLeave={leave}
            onClick={() => {
              const dot = near();
              if (dot) void app.do(selectResidues([dot.at]));
            }}
          />
        </Figure>
        <p class="note">
          A dot is a residue, placed by its <Term name="phi-psi">φ and ψ</Term>. Strong colours are
          free of clashes, and faint ones just about. They were worked out from a model with hard
          atoms, as Ramachandran did, so real structures go slightly over them.
          {kind() === 'all'
            ? ' The areas are those for most residues. Glycine, proline and what comes before proline are judged by their own.'
            : ''}
        </p>
        <Show when={number('outlier') + number('borderline') > 0}>
          <ResidueTable
            label="Residues outside the allowed areas"
            columns={['Residue', 'Region', 'φ', 'ψ']}
            numbers={2}
            rows={dots()
              .filter(({ region }) => region !== 'allowed')
              .sort((a, b) => ORDER.indexOf(b.region) - ORDER.indexOf(a.region))
              .map(({ at, region }) => ({
                key: `${at.object}/${at.copy}/${at.atom}`,
                residues: [at],
                cells: [
                  shortResidue(at),
                  NAMES[region],
                  `${minus(Math.round(at.phi))}°`,
                  `${minus(Math.round(at.psi))}°`,
                ],
              }))}
          />
        </Show>
      </Show>
    </>
  );
}

function tipFor(dot: Dot | null) {
  if (!dot) return null;
  const { at, x, y, region } = dot;
  const angles = `φ ${minus(Math.round(at.phi))}°, ψ ${minus(Math.round(at.psi))}°`;
  return { x, y, lines: [describeResidue(at), angles, NAMES[region]] };
}

const minus = (value: number) => String(value).replace('-', '−');

/** Told apart by shape as well as by colour. */
function Marker(props: { region: Region; x: number; y: number; size: number; ink: Ink }) {
  const shape = () => {
    const r = props.size;
    const [x, y] = [props.x, props.y];
    if (props.region === 'allowed') {
      return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
    const s = r * 1.4;
    return props.region === 'borderline'
      ? `M${x} ${y - s}L${x + s} ${y + s * 0.8}L${x - s} ${y + s * 0.8}Z`
      : `M${x} ${y - s}L${x + s} ${y}L${x} ${y + s}L${x - s} ${y}Z`;
  };
  const fill = () =>
    ({ allowed: props.ink.text, borderline: props.ink.warn, outlier: props.ink.bad })[props.region];
  return <path d={shape()} fill={fill()} stroke={props.ink.surface} stroke-width="1" />;
}
