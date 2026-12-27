import { createMemo, createSignal, For, Show } from 'solid-js';
import { shortResidue } from '../../analysis/names';
import { numberedPlaces } from '../../analysis/ticks';
import { onRamp } from '../../engine/color';
import type { ResidueRef } from '../../engine';
import { isAt, selectResidues } from '../../state/analysis';
import { useApp } from '../../state/app';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { ask } from './asked';
import { Figure } from './Figure';
import { FONT, type Ink, useInk } from './ink';

const LEFT = 38;
const TOP = 8;
const SIDE = 300;
const WIDTH = LEFT + SIDE + 10;
const HEIGHT = TOP + SIDE + 26;
/** Everything further apart looks the same, in ångströms. */
const FAR = 20;

/** How far each residue is from each other one (E10-S9). */
export function ContactMap(props: { selection: string }) {
  const app = useApp();
  const ink = useInk();
  const [between, setBetween] = createSignal<'trace' | 'closest'>('trace');
  const [near, setNear] = createSignal<{ x: number; y: number } | null>(null);

  const found = createMemo(() =>
    ask(app, (engine) => engine.distances(props.selection, between())),
  );
  const map = () => found().value;
  const picture = createMemo(() => {
    const now = map();
    return now ? paint(now.distances, now.residues.length, ink()) : '';
  });
  const scale = () => SIDE / (map()?.residues.length ?? 1);
  /** Where another chain or object begins. */
  const breaks = createMemo(() => {
    const residues = map()?.residues ?? [];
    return residues.flatMap((one, i) => (i > 0 && !sameChain(one, residues[i - 1]!) ? [i] : []));
  });
  const numbers = createMemo(() => {
    const residues = map()?.residues ?? [];
    const starts = [0, ...breaks(), residues.length];
    // With many chains, their names say more than numbers.
    if (starts.length > 3) {
      return starts.slice(0, -1).flatMap((start, i) => {
        const end = starts[i + 1]!;
        const label = residues[start]!.chain || residues[start]!.object;
        return (end - start) * scale() > 12 ? [{ at: (start + end) / 2, label }] : [];
      });
    }
    return starts.slice(0, -1).flatMap((start, i) => {
      const own = residues.slice(start, starts[i + 1]);
      const most = Math.max(1, (6 * own.length) / residues.length);
      const names = own.map(({ residueNumber }) => residueNumber);
      return numberedPlaces(names, most).map((place) => ({
        at: start + place + 0.5,
        label: names[place]!,
      }));
    });
  });
  const pointed = createMemo(() => {
    const atom = app.hover();
    const at = map()?.residues.findIndex((one) => isAt(one, atom)) ?? -1;
    return near() || at < 0 ? null : at;
  });
  const tip = () => {
    const [at, now] = [near(), map()];
    if (!at || !now) return null;
    const [a, b] = [now.residues[at.x], now.residues[at.y]];
    if (!a || !b) return null;
    const distance = now.distances[at.y * now.residues.length + at.x]!;
    return {
      x: LEFT + (at.x + 0.5) * scale(),
      y: TOP + (at.y + 0.5) * scale(),
      lines: [`${distance.toFixed(1)} Å`, `${shortResidue(a)} – ${shortResidue(b)}`],
    };
  };
  const follow = (event: PointerEvent & { currentTarget: SVGRectElement }) => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const size = map()?.residues.length ?? 0;
    const place = (part: number) => Math.max(0, Math.min(size - 1, Math.floor(part * size)));
    const at = {
      x: place((event.clientX - left) / width),
      y: place((event.clientY - top) / height),
    };
    const now = near();
    if (now && now.x === at.x && now.y === at.y) return;
    setNear(at);
    const residue = map()?.residues[at.x] ?? null;
    app.navigate((engine) => engine.point(residue));
  };

  return (
    <>
      <SegmentedControl
        label="Distances"
        options={[
          { value: 'trace', label: 'Cα' },
          { value: 'closest', label: 'Closest atoms' },
        ]}
        value={between()}
        onChange={setBetween}
      />
      <Show when={map()} fallback={<p>{found().problem}</p>}>
        {(now) => (
          <>
            <Figure
              label={`Contact map of ${now().residues.length} residues`}
              width={WIDTH}
              height={HEIGHT}
              name="contacts"
              table={{
                table: between() === 'trace' ? 'ca_distances' : 'distances',
                selection: props.selection,
              }}
              tip={tip()}
              legend={
                <div class="figure-legend">
                  <span
                    class="figure-ramp"
                    style={{
                      background: `linear-gradient(90deg, ${ink().ramp.toReversed().join()})`,
                    }}
                  />
                  <span>{`0 to ${FAR} Å or more`}</span>
                </div>
              }
            >
              <image
                href={picture()}
                x={LEFT}
                y={TOP}
                width={SIDE}
                height={SIDE}
                preserveAspectRatio="none"
                style={{ 'image-rendering': scale() > 1 ? 'pixelated' : 'auto' }}
              />
              <path
                d={[
                  ...breaks().map((at) => {
                    const place = at * scale();
                    return `M${LEFT + place} ${TOP}v${SIDE}M${LEFT} ${TOP + place}h${SIDE}`;
                  }),
                  `M${LEFT} ${TOP}h${SIDE}v${SIDE}h${-SIDE}Z`,
                ].join('')}
                fill="none"
                stroke={ink().axis}
              />
              <g font-family={FONT} font-size="11" fill={ink().muted}>
                <For each={numbers()} keyed={({ at }) => at}>
                  {(one) => (
                    <>
                      <text x={LEFT + one().at * scale()} y={TOP + SIDE + 15} text-anchor="middle">
                        {one().label}
                      </text>
                      <text x={LEFT - 6} y={TOP + one().at * scale() + 4} text-anchor="end">
                        {one().label}
                      </text>
                    </>
                  )}
                </For>
              </g>
              <Show when={near()}>
                {(at) => (
                  <path
                    data-live
                    d={cross(at().x, at().y, scale())}
                    stroke={ink().muted}
                    fill="none"
                  />
                )}
              </Show>
              <Show when={pointed() !== null}>
                <path
                  data-live
                  d={cross(pointed()!, pointed()!, scale())}
                  stroke={ink().muted}
                  fill="none"
                />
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
                onPointerLeave={() => {
                  setNear(null);
                  app.navigate((engine) => engine.point(null));
                }}
                onClick={() => {
                  const at = near();
                  if (!at) return;
                  const [a, b] = [now().residues[at.x]!, now().residues[at.y]!];
                  void app.do(selectResidues(a === b ? [a] : [a, b]));
                }}
              />
            </Figure>
            <p class="note">
              What is near stands out. Helices run along the diagonal, and pairs of strands show as
              lines beside or across it. A click selects both residues.
            </p>
          </>
        )}
      </Show>
    </>
  );
}

const sameChain = (a: ResidueRef, b: ResidueRef) =>
  a.chain === b.chain && a.object === b.object && a.copy === b.copy;

const cross = (x: number, y: number, scale: number) =>
  `M${LEFT + (x + 0.5) * scale} ${TOP}v${SIDE}M${LEFT} ${TOP + (y + 0.5) * scale}h${SIDE}`;

/** One pixel for each pair, as the address of a picture. */
function paint(distances: Float32Array, size: number, { ramp }: Ink): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const pen = canvas.getContext('2d')!;
  const image = pen.createImageData(size, size);
  const colors = ramp.map((hex) => parseInt(hex.slice(1), 16));
  const steps = Array.from({ length: 256 }, (_, i) => onRamp(colors, i / 255));
  const pixels = new Uint32Array(image.data.buffer);
  for (let i = 0; i < distances.length; i++) {
    const near = 1 - Math.min(distances[i]!, FAR) / FAR;
    const color = steps[Math.round(near * 255)]!;
    // The bytes are red, green, blue and alpha, and the lowest comes first.
    pixels[i] = 0xff000000 | ((color & 0xff) << 16) | (color & 0xff00) | (color >> 16);
  }
  pen.putImageData(image, 0, 0);
  return canvas.toDataURL();
}
