import { For, Show } from 'solid-js';
import type { ResidueRef } from '../../engine';
import { useApp } from '../../state/app';
import { isAt, selectResidues } from '../../state/analysis';
import { count } from '../../util/text';

export interface TableRow {
  readonly key: string;
  /** What a click selects. The first lights up under the pointer. */
  readonly residues: readonly ResidueRef[];
  /** The first one is on the button. */
  readonly cells: readonly string[];
}

/** More can't be read, and a spreadsheet has them all. */
const MOST_ROWS = 300;

/** Residues with what was found out about them, linked with the 3D view. */
export function ResidueTable(props: {
  label: string;
  /** The last `numbers` columns are numbers. */
  columns: readonly string[];
  numbers?: number;
  rows: readonly TableRow[];
}) {
  const app = useApp();
  const isNumber = (column: number) => column >= props.columns.length - (props.numbers ?? 0);
  const point = (residue: ResidueRef | null) => app.navigate((engine) => engine.point(residue));
  return (
    <div class="residue-table">
      <table aria-label={props.label}>
        <thead>
          <tr>
            <For each={props.columns}>
              {(column, i) => (
                <th scope="col" class={{ number: isNumber(i()) }}>
                  {column}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody onPointerLeave={() => point(null)}>
          <For each={props.rows.slice(0, MOST_ROWS)} keyed={(row) => row.key}>
            {(row) => (
              <tr
                class={{ pointed: row().residues.some((one) => isAt(one, app.hover())) }}
                onPointerEnter={() => point(row().residues[0] ?? null)}
                onClick={() => void app.do(selectResidues(row().residues))}
              >
                <For each={row().cells}>
                  {(cell, i) => (
                    <td class={{ number: isNumber(i()) }}>
                      {i() === 0 ? (
                        <button type="button" title="Select">
                          {cell}
                        </button>
                      ) : (
                        cell
                      )}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.rows.length > MOST_ROWS}>
        <p>{`These are the first ${MOST_ROWS} of ${count(props.rows.length, 'row')}.`}</p>
      </Show>
    </div>
  );
}
