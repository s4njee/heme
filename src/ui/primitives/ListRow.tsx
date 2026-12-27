import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Icon, type IconName } from './Icon';

/** A sidebar row: an icon and a name that act as one button, a count, and optional controls. */
export function ListRow(props: {
  icon: IconName;
  name: string;
  detail?: string;
  /** Longer text for the tooltip and screen readers. */
  description?: string;
  dimmed?: boolean;
  onClick: () => void;
  controls?: JSX.Element;
}) {
  return (
    <li class={['row', { dimmed: !!props.dimmed }]}>
      <button
        type="button"
        class="row-main"
        title={props.description}
        onClick={() => props.onClick()}
      >
        <Icon name={props.icon} />
        <span class="row-name">{props.name}</span>
        <Show when={props.detail}>
          <span class="row-detail">{props.detail}</span>
        </Show>
      </button>
      <Show when={props.controls}>
        <div class="row-controls">{props.controls}</div>
      </Show>
    </li>
  );
}
