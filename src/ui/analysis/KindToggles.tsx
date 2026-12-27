import { For } from 'solid-js';
import type { InteractionSummary } from '../../engine';
import { toHex } from '../../engine/color';
import { INTERACTION_NAMES } from '../../engine/interactions';
import { useApp } from '../../state/app';

/** Which types of a set of interactions to draw, and in what colours. */
export function KindToggles(props: { set: InteractionSummary }) {
  const app = useApp();
  return (
    <ul class="kinds" aria-label={`Types in ${props.set.name}`}>
      <For each={props.set.kinds} keyed={({ kind }) => kind}>
        {(one) => (
          <li>
            <label class={['toggle', { dimmed: one().count === 0 }]}>
              <input
                type="checkbox"
                checked={one().shown && one().count > 0}
                disabled={one().count === 0}
                onChange={(event) =>
                  void app.do({
                    name: event.currentTarget.checked ? 'show_interactions' : 'hide_interactions',
                    args: { types: one().kind, name: props.set.name },
                  })
                }
              />
              <span class="key-line" style={{ 'border-color': toHex(one().color) }} />
              <span class="kind-name">{INTERACTION_NAMES[one().kind]}</span>
              <span class="number">{one().count.toLocaleString('en-US')}</span>
            </label>
          </li>
        )}
      </For>
    </ul>
  );
}
