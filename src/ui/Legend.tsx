import { For } from 'solid-js';

/** What to do on the left, and how on the right. */
export function Legend(props: { rows: readonly (readonly [what: string, how: string])[] }) {
  return (
    <dl class="legend">
      <For each={props.rows}>
        {([what, how]) => (
          <div>
            <dt>{what}</dt>
            <dd>{how}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}
