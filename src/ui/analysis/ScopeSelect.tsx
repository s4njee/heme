import { For } from 'solid-js';
import type { Scope } from '../../state/analysis';

/** Which part of the scene to look at. */
export function ScopeSelect(props: {
  label: string;
  scopes: readonly Scope[];
  value: string;
  onChange: (selection: string) => void;
}) {
  return (
    <select
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value)}
    >
      <For each={props.scopes} keyed={({ selection }) => selection}>
        {(scope) => (
          <option value={scope().selection} selected={scope().selection === props.value}>
            {scope().label}
          </option>
        )}
      </For>
    </select>
  );
}
