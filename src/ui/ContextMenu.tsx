import { createEffect, createSignal, For, Show } from 'solid-js';
import { type SchemeName, SCHEMES } from '../commands/schemes';
import type { Command } from '../commands/types';
import type { AtomInfo, Granularity, Pick } from '../engine';
import { expressionFor } from '../selection/pick';
import { useApp } from '../state/app';
import { placeFor } from '../state/measuring';
import { CLICKED } from '../state/picking';
import { colorBy, Swatches } from './ColorChoices';
import { LabelChoices } from './LabelChoices';
import { moveFocus } from './primitives/focus';
import { DRAWN, labelOf } from './representations';
import { polarContacts, visible } from './RowMenus';

const LEVELS = ['atom', 'residue', 'chain', 'object'] as const satisfies readonly Granularity[];
type Level = (typeof LEVELS)[number];

/** Those that say something about a part of a structure. The Colour menu has them all. */
const SCHEMES_HERE = [
  'chain',
  'element',
  'ss',
  'residue_type',
  'hydrophobicity',
  'b_factor',
] as const satisfies readonly SchemeName[];

/** What can be done with an atom that was right-clicked, or with what it is part of. */
export function ContextMenu() {
  const app = useApp();
  let menu!: HTMLDivElement;

  createEffect(
    () => app.menu(),
    (pick) => {
      if (pick) {
        menu.showPopover();
        place(menu, pick);
        menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
      } else if (menu.matches(':popover-open')) {
        menu.hidePopover();
      }
    },
  );

  return (
    <div
      ref={menu}
      popover="auto"
      role="menu"
      aria-label="What was clicked"
      class="menu context-menu"
      onToggle={(event) => event.newState === 'closed' && app.closeMenu()}
      onKeyDown={(event) => {
        moveFocus(event, 'button, input', 'vertical');
        moveFocus(event, 'button, input', 'horizontal');
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Show when={app.menu()?.atom} keyed>
        {(atom) => <Actions atom={atom} />}
      </Show>
    </div>
  );
}

function Actions(props: { atom: AtomInfo }) {
  const app = useApp();
  // A cartoon stands for whole residues, so there is no atom to act on.
  const levels = () => LEVELS.filter((level) => level !== 'atom' || props.atom.atomName);
  const [chosen, setChosen] = createSignal<Level | null>(null);
  const level = (): Level => {
    const usual = app.view()?.granularity;
    return chosen() ?? levels().find((l) => l === usual) ?? 'residue';
  };
  const selection = () => expressionFor(props.atom, level());
  const run = (command: Command) => {
    app.closeMenu();
    void app.do(command);
  };
  return (
    <>
      <p class="menu-title">
        <strong>{nameOf(props.atom, level())}</strong>
        <span>
          {level() === 'object' ? '' : props.atom.object}
          {props.atom.copy !== null && level() !== 'object' ? `, copy ${props.atom.copy}` : ''}
        </span>
      </p>
      <div class="segmented" role="group" aria-label="Act on">
        <For each={levels()}>
          {(option) => (
            <button
              type="button"
              role="menuitemradio"
              tabindex={-1}
              aria-checked={level() === option ? 'true' : 'false'}
              onClick={() => setChosen(option)}
            >
              {option.charAt(0).toUpperCase() + option.slice(1)}
            </button>
          )}
        </For>
      </div>
      <div class="menu-grid" role="group" aria-label="Look">
        <Item onSelect={() => run({ name: 'zoom', args: { selection: selection() } })}>Zoom</Item>
        <Item onSelect={() => run({ name: 'center', args: { selection: selection() } })}>
          Centre
        </Item>
        <Item onSelect={() => run({ name: 'orient', args: { selection: selection() } })}>
          Orient
        </Item>
        <Item
          onSelect={() => run({ name: 'select', args: { name: CLICKED, selection: selection() } })}
        >
          Select
        </Item>
        <Item
          title="A distance from here to what is clicked next"
          onSelect={() => {
            const { atom } = props;
            const place = app.ask((engine) => placeFor(atom, 'atoms', engine));
            app.closeMenu();
            if (!place || 'problem' in place) return app.measure();
            app.measure({ kind: 'distance', from: 'atoms', clicked: [place] });
          }}
        >
          Measure
        </Item>
        <Item
          title="Possible hydrogen bonds with everything else that is shown"
          onSelect={() => run(polarContacts(selection(), level() !== 'object'))}
        >
          Contacts
        </Item>
        <Show when={level() === 'atom' || level() === 'residue'}>
          <Item
            title="This residue with what is around it, and the rest dimmed"
            onSelect={() =>
              run({
                name: 'focus',
                args: { selection: expressionFor(props.atom, 'residue') },
              })
            }
          >
            Close-up
          </Item>
        </Show>
      </div>
      <For each={['show', 'hide'] as const}>
        {(name) => (
          <div role="group" aria-label={name === 'show' ? 'Show' : 'Hide'}>
            <h3>{name === 'show' ? 'Show' : 'Hide'}</h3>
            <div class="menu-grid">
              <For each={name === 'show' ? DRAWN : ([...DRAWN, 'everything'] as const)}>
                {(representation) => (
                  <Item
                    onSelect={() => run({ name, args: { representation, selection: selection() } })}
                  >
                    {labelOf(representation)}
                  </Item>
                )}
              </For>
            </div>
          </div>
        )}
      </For>
      <div role="group" aria-label="Label">
        <h3>Label</h3>
        <LabelChoices
          selection={visible(selection())}
          clear={selection()}
          run={run}
          close={() => app.closeMenu()}
        />
      </div>
      <div role="group" aria-label="Colour">
        <h3>Colour</h3>
        <Swatches
          onPick={(color) => run({ name: 'color', args: { color, selection: selection() } })}
        />
        <div class="menu-grid menu-grid-wide">
          <For each={SCHEMES_HERE}>
            {(scheme) => (
              <Item onSelect={() => run(colorBy(scheme, selection()))}>
                {SCHEMES[scheme].label}
              </Item>
            )}
          </For>
        </div>
      </div>
    </>
  );
}

function Item(props: { children: string; title?: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabindex={-1}
      title={props.title}
      onClick={() => props.onSelect()}
    >
      {props.children}
    </button>
  );
}

function nameOf(atom: AtomInfo, level: Level): string {
  const residue = `${atom.residueName} ${atom.residueNumber}`.trim();
  switch (level) {
    case 'atom':
      return `${residue} ${atom.atomName}`;
    case 'residue':
      return `${residue}, chain ${atom.chain}`;
    case 'chain':
      return `Chain ${atom.chain}`;
    case 'object':
      return atom.object;
  }
}

/** Next to the pointer, but always on the screen. */
function place(menu: HTMLElement, { x, y }: Pick): void {
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
}
