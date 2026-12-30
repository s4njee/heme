import type { JSX } from '@solidjs/web';
import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { moveFocus } from './focus';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  readonly label: string;
  /** A few words on what it does. */
  readonly detail?: string;
  readonly onSelect: () => void;
  readonly danger?: boolean;
  /** Whether it is the one in use, in a menu to choose one from. */
  readonly current?: boolean;
}

interface MenuButtonProps {
  icon?: IconName;
  /** Instead of an icon. */
  letter?: string;
  label: string;
  tooltip?: boolean;
  disabled?: boolean;
}

/** An icon button that opens a menu. The browser's popover handles layering and dismissal. */
export function MenuButton(props: MenuButtonProps & { items: readonly MenuItem[] }) {
  return (
    <PopoverButton {...props}>
      {(close) => (
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              role="menuitem"
              tabindex={-1}
              class={{ danger: !!item.danger, current: !!item.current }}
              aria-current={item.current ? 'true' : undefined}
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              {item.label}
              <Show when={item.detail}>
                <small>{item.detail}</small>
              </Show>
            </button>
          )}
        </For>
      )}
    </PopoverButton>
  );
}

/** The same, for menus with more than a list in them. */
export function PopoverButton(
  props: MenuButtonProps & { class?: string; children: (close: () => void) => JSX.Element },
) {
  const id = createUniqueId();
  // Closed menus are empty: a panel can have hundreds of them.
  const [open, setOpen] = createSignal(false);
  let button!: HTMLButtonElement;
  let menu!: HTMLDivElement;

  const place = () => {
    const anchor = button.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const below = anchor.bottom + height + 4 <= window.innerHeight;
    menu.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4))}px`;
    menu.style.top = `${below ? anchor.bottom + 4 : Math.max(4, anchor.top - height - 4)}px`;
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        class={props.letter ? 'letter-button' : 'icon-button'}
        aria-label={props.label}
        aria-haspopup="menu"
        title={props.letter ? props.label : undefined}
        data-tooltip={props.tooltip ? props.label : undefined}
        data-tooltip-align="end"
        disabled={props.disabled}
        popovertarget={id}
      >
        {props.letter ?? <Icon name={props.icon ?? 'more'} />}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={props.label}
        class={['menu', props.class]}
        onBeforeToggle={(event) => event.newState === 'open' && setOpen(true)}
        onToggle={(event) => (event.newState === 'open' ? place() : setOpen(false))}
        onKeyDown={(event) => moveFocus(event, '[role="menuitem"]', 'vertical')}
      >
        <Show when={open()}>{props.children(() => menu.hidePopover())}</Show>
      </div>
    </>
  );
}
