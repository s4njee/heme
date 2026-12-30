import { For, Show } from 'solid-js';
import type { Legend } from '../engine';
import { distinctLegends, isLight, toHex } from '../engine/color';
import { densityLegend } from '../engine/density';
import { interactionLegend } from '../engine/interactions';
import { useApp } from '../state/app';

/** What the data-driven colours in the 3D view mean (E4-S7). */
export function ColorLegend() {
  const app = useApp();
  const legends = () => {
    const lines = interactionLegend(app.interactions());
    const maps = densityLegend(app.densities());
    const field = app.view()?.fieldLegend;
    const hollows = app.view()?.hollowsLegend;
    return distinctLegends([
      ...app.objects().flatMap((object) => (object.enabled ? object.legends : [])),
      ...(lines ? [lines] : []),
      ...(maps ? [maps] : []),
      ...(field ? [field] : []),
      ...(hollows ? [hollows] : []),
    ]);
  };
  return (
    <Show when={app.view()?.legend && legends().length > 0 ? app.view() : null}>
      {(view) => (
        <aside
          class={['color-legend', { 'color-legend-light': isLight(view().background) }]}
          aria-label="What the colours mean"
        >
          <For each={legends()} keyed={(legend) => JSON.stringify(legend)}>
            {(legend) => <Entry legend={legend()} />}
          </For>
        </aside>
      )}
    </Show>
  );
}

function Entry(props: { legend: Legend }) {
  return (
    <section aria-label={props.legend.title}>
      <h3>{props.legend.title}</h3>
      {props.legend.kind === 'ramp' ? (
        <>
          <div
            class="ramp"
            style={{
              background: `linear-gradient(90deg, ${props.legend.colors.map(toHex).join()})`,
            }}
          />
          <p class="ramp-labels">
            <For each={props.legend.labels}>{(label) => <span>{label}</span>}</For>
          </p>
        </>
      ) : (
        <ul>
          <For each={props.legend.keys} keyed={({ label, color }) => `${color} ${label}`}>
            {(key) => (
              <li>
                <span class="key" style={{ background: toHex(key().color) }} />
                <span title={key().label}>{key().label}</span>
              </li>
            )}
          </For>
        </ul>
      )}
      <Show when={props.legend.note}>
        <p>{props.legend.note}</p>
      </Show>
    </section>
  );
}
