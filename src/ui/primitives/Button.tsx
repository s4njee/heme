import type { JSX } from '@solidjs/web';
import { Icon, type IconName } from './Icon';

export function Button(props: {
  children: JSX.Element;
  onClick?: () => void;
  primary?: boolean;
  type?: 'button' | 'submit';
  disabled?: boolean;
}) {
  return (
    <button
      type={props.type ?? 'button'}
      class={['button', { 'button-primary': !!props.primary }]}
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
    >
      {props.children}
    </button>
  );
}

/** An icon on its own. The label is read aloud and shown as a tooltip. */
export function IconButton(props: {
  icon: IconName;
  label: string;
  onClick: () => void;
  /** For buttons that turn something on and off. */
  pressed?: boolean;
  tooltip?: 'start' | 'end';
  disabled?: boolean;
  tabindex?: 0 | -1;
}) {
  return (
    <button
      type="button"
      class="icon-button"
      aria-label={props.label}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      data-tooltip={props.label}
      data-tooltip-align={props.tooltip ?? 'end'}
      disabled={props.disabled}
      tabindex={props.tabindex}
      onClick={() => props.onClick()}
    >
      <Icon name={props.icon} />
    </button>
  );
}
