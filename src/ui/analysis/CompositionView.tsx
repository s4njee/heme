import { createMemo, createSignal, For, Show } from 'solid-js';
import { compositionOf } from '../../analysis/composition';
import { titled } from '../../analysis/names';
import { ticks } from '../../analysis/ticks';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { ask } from './asked';
import { Figure } from './Figure';
import { FONT, useInk } from './ink';

const WIDTH = 348;
const LEFT = 58;
const ACROSS = WIDTH - LEFT - 40;
const ROW = 18;
const BAR = 12;
const TOP = 6;

/** What a protein or nucleic acid is made of (E10-S11). */
export function CompositionView(props: { selection: string }) {
  const app = useApp();
  const ink = useInk();
  const [near, setNear] = createSignal<number | null>(null);
  const residues = createMemo(() => ask(app, (engine) => engine.residues(props.selection)));
  const found = createMemo(() => compositionOf(residues().value ?? []));
  const most = () => found()?.counts[0]?.count ?? 1;
  const long = (value: number) => Math.max(2, (value / most()) * ACROSS);
  const shown = () => found()?.counts ?? [];
  const tip = () => {
    const at = near();
    const one = at === null ? undefined : shown()[at];
    if (!one || at === null) return null;
    const share = (100 * one.count) / found()!.residues;
    return {
      x: LEFT + long(one.count) / 2,
      y: TOP + at * ROW + ROW / 2,
      lines: [`${one.count} ${titled(one.name)}`, `${share.toFixed(1)}% of the residues`],
    };
  };
  return (
    <Show
      when={found()}
      fallback={<p>{residues().problem || 'There is no protein or nucleic acid there.'}</p>}
    >
      {(now) => (
        <>
          <dl class="figures">
            <div>
              <dt>Weight</dt>
              <dd>{`${(now().weight / 1000).toFixed(1)} kDa`}</dd>
            </div>
            <div>
              <dt>Residues</dt>
              <dd>{now().residues.toLocaleString('en-US')}</dd>
            </div>
            <div>
              <dt>Charge at pH 7</dt>
              <dd>{signed(now().charge)}</dd>
            </div>
            <Show when={now().isoelectric !== null}>
              <div>
                <dt>pI</dt>
                <dd>{now().isoelectric!.toFixed(1)}</dd>
              </div>
            </Show>
          </dl>
          <Figure
            label={`How often each residue occurs in ${count(now().residues, 'residue')}`}
            width={WIDTH}
            height={TOP + shown().length * ROW + 22}
            name="composition"
            table={{ table: 'composition', selection: props.selection }}
            tip={tip()}
          >
            <For each={ticks(0, most(), 4).filter(Number.isInteger)}>
              {(value) => (
                <g font-family={FONT} font-size="11" fill={ink().muted}>
                  <path
                    d={`M${LEFT + (value / most()) * ACROSS} ${TOP}v${shown().length * ROW}`}
                    stroke={value === 0 ? ink().axis : ink().grid}
                  />
                  <text
                    x={LEFT + (value / most()) * ACROSS}
                    y={TOP + shown().length * ROW + 15}
                    text-anchor="middle"
                  >
                    {String(value)}
                  </text>
                </g>
              )}
            </For>
            <For each={shown()}>
              {({ code, name, count: number }, i) => {
                const y = () => TOP + i() * ROW + (ROW - BAR) / 2;
                return (
                  <g
                    font-family={FONT}
                    font-size="12"
                    onPointerEnter={() => setNear(i())}
                    onPointerLeave={() => setNear(null)}
                  >
                    <rect x="0" y={TOP + i() * ROW} width={WIDTH} height={ROW} fill="transparent" />
                    <text x={LEFT - 8} y={y() + 10} text-anchor="end" fill={ink().text}>
                      {code === 'X' || code === name ? name : `${titled(name)} ${code}`}
                    </text>
                    <path d={bar(LEFT, y(), long(number), BAR)} fill={ink().data} />
                    <text x={LEFT + long(number) + 6} y={y() + 10} fill={ink().muted}>
                      {String(number)}
                    </text>
                  </g>
                );
              }}
            </For>
          </Figure>
          <p class="note">
            {`Counted from the ${now().residues.toLocaleString('en-US')} residues that were seen, in ${count(now().chains, 'chain')}. What the experiment didn’t see is missing here too.`}
            {now().unknown > 0
              ? ` The weight leaves out ${count(now().unknown, 'residue')} that Heme doesn’t know.`
              : ''}
          </p>
        </>
      )}
    </Show>
  );
}

/** Rounded only at the end that says how much. */
function bar(x: number, y: number, width: number, height: number): string {
  const r = Math.min(4, width / 2);
  return `M${x} ${y}h${width - r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${r - width}Z`;
}

function signed(value: number): string {
  const text = Math.abs(value).toFixed(1);
  return text === '0.0' ? text : `${value < 0 ? '−' : '+'}${text}`;
}
