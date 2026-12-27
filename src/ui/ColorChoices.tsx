import { For } from 'solid-js';
import { NAMED_COLORS } from '../commands/colors';
import type { Command } from '../commands/types';
import type { ObjectSummary } from '../engine';
import { toHex } from '../engine/color';
import { PopoverButton } from './primitives/Menu';
import { SCHEMES, type SchemeName } from '../commands/schemes';
import { useApp } from '../state/app';
import { target } from './shortcuts';

const COLORS = ['white', 'red', 'orange', 'yellow', 'forest', 'cyan', 'marine', 'purple', 'pink'];

const GROUPS: readonly { readonly label: string; readonly schemes: readonly SchemeName[] }[] = [
  { label: 'What it is', schemes: ['chain', 'entity', 'molecule', 'object', 'copy', 'state'] },
  { label: 'Structure', schemes: ['ss', 'rainbow', 'domain'] },
  {
    label: 'Chemistry',
    schemes: ['element', 'residue_type', 'polarity', 'charge', 'hydrophobicity', 'electrostatic'],
  },
  { label: 'Certainty', schemes: ['b_factor', 'occupancy'] },
  { label: 'Comparison', schemes: ['deviation'] },
];

/** Colours the selection if there is one, and otherwise everything that is turned on. */
export function ColorMenu() {
  const app = useApp();
  const enabled = () => app.objects().filter((object) => object.enabled);
  const chosen = () => {
    const { selection } = target(app);
    if (selection) return selection;
    if (enabled().length === app.objects().length) return undefined;
    return enabled()
      .map(({ name }) => name)
      .join(' or ');
  };
  return (
    <PopoverButton
      icon="palette"
      label="Colour"
      tooltip
      class="color-menu"
      disabled={enabled().length === 0}
    >
      {(close) => (
        <>
          <p class="menu-title">
            <strong>Colour</strong>
            <span>{target(app).selection ? 'the selection' : 'everything shown'}</span>
          </p>
          <ColorChoices
            selection={chosen()}
            objects={enabled()}
            run={(command) => {
              close();
              void app.do(command);
            }}
          />
        </>
      )}
    </PopoverButton>
  );
}

/** Every way to colour `selection`, which is all or part of `objects`. */
export function ColorChoices(props: {
  selection: string | undefined;
  objects: readonly ObjectSummary[];
  run: (command: Command) => void;
}) {
  const app = useApp();
  const fits = (scheme: SchemeName) => {
    if (scheme === 'object') return props.objects.length > 1;
    if (scheme === 'deviation') {
      const pair = app.comparison();
      return props.objects.some(({ name }) => name === pair?.mobile || name === pair?.target);
    }
    if (scheme === 'copy') return props.objects.some(({ copies = 1 }) => copies > 1);
    if (scheme === 'state') return props.objects.some(({ states }) => states > 1);
    return true;
  };
  const labelOf = (scheme: SchemeName) =>
    scheme === 'b_factor' && props.objects.every(({ predicted }) => predicted)
      ? 'Confidence (pLDDT)'
      : SCHEMES[scheme].label;
  return (
    <>
      <Swatches
        onPick={(color) =>
          props.run({ name: 'color', args: { color, ...selectionOf(props.selection) } })
        }
      />
      <For each={GROUPS.filter(({ schemes }) => schemes.some(fits))}>
        {(group) => (
          <div role="group" aria-label={group.label}>
            <h3>{group.label}</h3>
            <div class="menu-grid menu-grid-wide">
              <For each={group.schemes.filter(fits)}>
                {(scheme) => (
                  <button
                    type="button"
                    role="menuitem"
                    tabindex={-1}
                    title={SCHEMES[scheme].summary}
                    onClick={() => props.run(colorBy(scheme, props.selection))}
                  >
                    {labelOf(scheme)}
                  </button>
                )}
              </For>
              {group.schemes.includes('element') && (
                <button
                  type="button"
                  role="menuitem"
                  tabindex={-1}
                  title="Leaves carbons as they are"
                  onClick={() =>
                    props.run({ name: 'util.cnc', args: selectionOf(props.selection) })
                  }
                >
                  All but carbon
                </button>
              )}
            </div>
          </div>
        )}
      </For>
    </>
  );
}

export function colorBy(scheme: SchemeName, selection: string | undefined): Command {
  return { name: 'color', args: { color: `by ${scheme}`, ...selectionOf(selection) } };
}

const selectionOf = (selection: string | undefined) => (selection ? { selection } : {});

/** A few of PyMOL's colours, and any other. */
export function Swatches(props: { onPick: (color: string) => void }) {
  const paint = (color: string) => props.onPick(color);
  return (
    <div class="swatches" role="group" aria-label="One colour">
      <For each={COLORS}>
        {(color) => (
          <button
            type="button"
            role="menuitem"
            tabindex={-1}
            class="swatch"
            style={{ background: toHex(NAMED_COLORS[color]!) }}
            aria-label={color}
            title={color}
            onClick={() => paint(color)}
          />
        )}
      </For>
      <input
        type="color"
        class="swatch swatch-any"
        role="menuitem"
        tabindex={-1}
        aria-label="Another colour"
        title="Another colour"
        value="#4a9ff0"
        onChange={(event) => paint(event.currentTarget.value)}
      />
    </div>
  );
}
