import { For, Show } from 'solid-js';
import { describePoint, formatValue } from '../commands/measured';
import { useApp } from '../state/app';
import { count } from '../util/text';
import { Button } from './primitives/Button';

/** Polar contacts can come in thousands, which only a spreadsheet can make something of. */
const MOST_ROWS = 500;

/** Every value of every measurement, and a way to get them out. */
export function MeasurementTable() {
  const app = useApp();
  const values = () => {
    // The engine says when they change, but not what they are between.
    app.measurements();
    return app.ask((engine) => engine.measuredValues()) ?? [];
  };
  const isOn = (name: string) => app.measurements().some((one) => one.name === name && one.enabled);
  const several = () => app.objects().length > 1;
  return (
    <>
      <div class="values" tabindex={0} role="region" aria-label="Measured values">
        <Show
          when={values().length > 0}
          fallback={<p>No measurements yet. Press M, then click two atoms.</p>}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Between</th>
                <th scope="col" class="number">
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={values().slice(0, MOST_ROWS)}>
                {(one) => (
                  <tr class={{ dimmed: !isOn(one.name) }}>
                    <td>{one.name}</td>
                    <td>
                      {one.points.map((point) => describePoint(point, several())).join(' – ')}
                    </td>
                    <td class="number">{formatValue(one)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>
      <div class="values-actions">
        <Button
          disabled={values().length === 0}
          onClick={() => void app.do({ name: 'save', args: { filename: 'measurements.csv' } })}
        >
          Save as CSV
        </Button>
        <Show when={values().length > 0}>
          <span>
            {count(values().length, 'value')}
            {values().length > MOST_ROWS ? `, of which these are the first ${MOST_ROWS}` : ''}
          </span>
        </Show>
      </div>
    </>
  );
}
