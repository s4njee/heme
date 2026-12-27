import { createUniqueId, Show } from 'solid-js';
import { Icon, type IconName } from './Icon';

/** A single-line field. Holds no state: the owner keeps the text. */
export function TextField(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  icon?: IconName;
  /** Read out with the field, and shown beneath it. */
  error?: string;
  /** Take focus when the dialog around the field opens. */
  autofocus?: boolean;
}) {
  const errorId = createUniqueId();
  return (
    <div class="field">
      <div class="field-box">
        <Show when={props.icon}>{(icon) => <Icon name={icon()} />}</Show>
        <input
          autofocus={props.autofocus}
          type="text"
          aria-label={props.label}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={props.error ? errorId : undefined}
          placeholder={props.placeholder}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          value={props.value}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
      </div>
      <Show when={props.error}>
        <p class="field-error" id={errorId}>
          {props.error}
        </p>
      </Show>
    </div>
  );
}
