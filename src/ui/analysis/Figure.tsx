import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { TableName } from '../../analysis/tables';
import { useApp } from '../../state/app';
import { Button } from '../primitives/Button';
import { useInk } from './ink';
import { saveFigure } from './save-figure';

/** What is said next to the pointer. The first line stands out. */
export interface Tip {
  /** In the drawing. */
  readonly x: number;
  readonly y: number;
  readonly lines: readonly string[];
}

/** A plot, what it says under the pointer, and ways to save it. */
export function Figure(props: {
  /** What it shows, for those who can't see it. */
  label: string;
  /** The size of the drawing; it is scaled to the width of the panel. */
  width: number;
  height: number;
  /** Files are called this, after what they are of. */
  name: string;
  table?: { readonly table: TableName; readonly selection: string };
  tip?: Tip | null;
  /** Under the drawing, such as what its colours mean. */
  legend?: JSX.Element;
  children: JSX.Element;
}) {
  const ink = useInk();
  let drawing!: SVGSVGElement;
  return (
    <figure class="figure">
      <div class="figure-drawing" style={{ background: ink().surface }}>
        <svg
          ref={drawing}
          role="img"
          aria-label={props.label}
          viewBox={`0 0 ${props.width} ${props.height}`}
        >
          {props.children}
        </svg>
        <Show when={props.tip}>
          {(tip) => (
            <div
              class={['tip', { 'tip-left': tip().x > props.width / 2 }]}
              style={{
                left: `${(100 * tip().x) / props.width}%`,
                top: `${(100 * tip().y) / props.height}%`,
              }}
            >
              <For each={tip().lines}>{(line) => <span>{line}</span>}</For>
            </div>
          )}
        </Show>
      </div>
      {props.legend}
      <SaveButtons
        name={props.name}
        table={props.table}
        drawing={() => drawing}
        surface={ink().surface}
      />
    </figure>
  );
}

export function SaveButtons(props: {
  name: string;
  table?: { readonly table: TableName; readonly selection: string };
  drawing?: () => SVGSVGElement;
  surface?: string;
}) {
  const app = useApp();
  const stem = () => {
    const names = app.objects().flatMap(({ enabled, name }) => (enabled ? [name] : []));
    return [...names.slice(0, 3), props.name].join('-');
  };
  return (
    <div class="save-buttons" role="group" aria-label="Save">
      <Show when={props.table}>
        {(table) => (
          <Button
            onClick={() => {
              const { table: name, selection } = table();
              const args = { table: name, filename: `${stem()}.csv` };
              void app.do({
                name: 'save_table',
                args: selection ? { ...args, selection } : args,
              });
            }}
          >
            Save as CSV
          </Button>
        )}
      </Show>
      <Show when={props.drawing}>
        <For each={['svg', 'png'] as const}>
          {(format) => (
            <Button
              onClick={() =>
                void saveFigure(props.drawing!(), stem(), format, props.surface ?? '#ffffff')
              }
            >
              {format.toUpperCase()}
            </Button>
          )}
        </For>
      </Show>
    </div>
  );
}
