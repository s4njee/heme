import type { JSX } from '@solidjs/web';
import { For, Show, untrack } from 'solid-js';
import { freeName } from '../commands/names';
import { PRESET_NAMES, PRESETS } from '../commands/presets';
import type { Command } from '../commands/types';
import type { ObjectSummary } from '../engine';
import { useApp } from '../state/app';
import { moveBy } from '../state/arrange';
import { CLICKED } from '../state/picking';
import { ColorChoices } from './ColorChoices';
import { LabelChoices } from './LabelChoices';
import { PopoverButton } from './primitives/Menu';
import { DRAWN, labelOf } from './representations';

/** What a row of the panel stands for. */
export interface Target {
  readonly kind: 'all' | 'group' | 'object' | 'part' | 'selection';
  /** For people, and for new objects made from it. */
  readonly name: string;
  /** What commands act on; undefined for everything. */
  readonly selection: string | undefined;
  /** The objects that it is, or is part of. */
  readonly objects: readonly ObjectSummary[];
  /** Whether it is a ligand or ion, to look at up close. */
  readonly ligand?: boolean;
}

/** PyMOL's five buttons: action, show, hide, label and colour. */
export function RowMenus(props: { target: Target; onRename: () => void }) {
  const app = useApp();
  const runner = (close: () => void) => (command: Command) => {
    close();
    void app.do(command);
  };
  const menu = (
    letter: string,
    label: string,
    content: (run: Run, close: Close) => JSX.Element,
  ) => (
    <PopoverButton letter={letter} label={`${label} ${props.target.name}`} class="row-menu">
      {(close) => (
        <>
          <p class="menu-title">
            <strong>{label}</strong>
            <span>{props.target.kind === 'all' ? 'everything' : props.target.name}</span>
          </p>
          {content(runner(close), close)}
        </>
      )}
    </PopoverButton>
  );
  return (
    <>
      {menu('A', 'Actions', (run, close) => (
        <Actions target={props.target} run={run} close={close} onRename={() => props.onRename()} />
      ))}
      {menu('S', 'Show', (run) => (
        <ShowMenu target={props.target} run={run} />
      ))}
      {menu('H', 'Hide', (run) => (
        <HideMenu target={props.target} run={run} />
      ))}
      {menu('L', 'Label', (run, close) => (
        <LabelMenu target={props.target} run={run} close={close} />
      ))}
      {menu('C', 'Colour', (run) => (
        <ColorChoices selection={props.target.selection} objects={props.target.objects} run={run} />
      ))}
    </>
  );
}

/** How close other copies in a crystal have to come to count as neighbours, in ångströms. */
const NEIGHBOURS = 5;

type Run = (command: Command) => void;
type Close = () => void;
interface MenuProps {
  target: Target;
  run: Run;
}

/** What can be seen of a selection. */
export function visible(selection: string | undefined): string {
  if (selection === undefined) return 'visible';
  return `${/\sor\s/i.test(selection) ? `(${selection})` : selection} and visible`;
}

/** Dashes between what can form hydrogen bonds. Their lengths would hide small ones. */
export const polarContacts = (selection: string | undefined, outside: boolean): Command => ({
  name: 'distance',
  args: {
    name: visible(selection),
    selection1: visible(outside ? `not (${selection})` : selection),
    mode: '2',
    label: 'off',
  },
});

const only = ({ selection }: Target) => (selection === undefined ? {} : { selection });

function Item(props: {
  children: string;
  title?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabindex={-1}
      title={props.title}
      disabled={props.disabled}
      class={{ danger: !!props.danger }}
      onClick={() => props.onSelect()}
    >
      {props.children}
    </button>
  );
}

function Group(props: { label: string; wide?: boolean; children: JSX.Element }) {
  return (
    <div role="group" aria-label={props.label}>
      <h3>{props.label}</h3>
      <div class={['menu-grid', { 'menu-grid-wide': !!props.wide }]}>{props.children}</div>
    </div>
  );
}

function Actions(props: MenuProps & { close: Close; onRename: () => void }) {
  const app = useApp();
  // The menu is made anew each time it opens.
  const target = untrack(() => props.target);
  const { kind, name, objects } = target;
  const taken = () => [
    ...app.objects().flatMap((object) => [object.name, object.group ?? object.name]),
    ...app.selections().map((selection) => selection.name),
  ];
  const isWhole = kind !== 'part' && kind !== 'selection';
  const within = (atoms: string) =>
    target.selection === undefined ? atoms : `${target.selection} and ${atoms}`;
  const moves = () =>
    kind === 'object' || kind === 'group'
      ? ([-1, 1] as const).map((step) => moveBy({ kind, name }, step, app.objects()))
      : [];
  /** One after the other, for as long as they work. */
  const doAll = async (commands: readonly Command[] | null | undefined) => {
    props.close();
    for (const command of commands ?? []) if (!(await app.do(command))) return;
  };
  const rename = () => {
    props.close();
    props.onRename();
  };
  const copyName = () => freeName(name.replace(/[^\p{L}\p{N}_]+/gu, '_'), taken());
  const inGroup = () => (kind === 'object' ? (objects[0]?.group ?? null) : null);
  const otherGroups = () =>
    [...new Set(app.objects().flatMap(({ group }) => group ?? []))].filter(
      (group) => group !== inGroup(),
    );

  return (
    <>
      <div class="menu-grid" role="group" aria-label="Look">
        <Item onSelect={() => props.run({ name: 'zoom', args: only(target) })}>Zoom</Item>
        <Item onSelect={() => props.run({ name: 'orient', args: only(target) })}>Orient</Item>
        <Item onSelect={() => props.run({ name: 'center', args: only(target) })}>Centre</Item>
        <Show when={target.ligand}>
          <Item
            title="With the residues around it, and the rest dimmed"
            onSelect={() => props.run({ name: 'focus', args: { selection: target.selection! } })}
          >
            Close-up
          </Item>
        </Show>
      </div>
      <Show when={isWhole}>
        <Group label="Preset">
          <For each={PRESET_NAMES}>
            {(preset) => (
              <Item
                title={PRESETS[preset].summary}
                onSelect={() =>
                  props.run({
                    name: 'preset',
                    args: { name: preset, ...(kind === 'all' ? {} : { object: name }) },
                  })
                }
              >
                {PRESETS[preset].label}
              </Item>
            )}
          </For>
        </Group>
      </Show>
      <Show when={kind === 'object' || kind === 'group'}>
        <Group label="Arrange" wide>
          <Item onSelect={rename}>Rename…</Item>
          <Show when={kind === 'object'}>
            <Item
              onSelect={() =>
                props.run({ name: 'create', args: { name: copyName(), selection: name } })
              }
            >
              Duplicate
            </Item>
          </Show>
          <Item disabled={!moves()[0]} onSelect={() => void doAll(moves()[0])}>
            Move up
          </Item>
          <Item disabled={!moves()[1]} onSelect={() => void doAll(moves()[1])}>
            Move down
          </Item>
          <Show when={kind === 'object'}>
            <Item
              onSelect={() =>
                props.run({
                  name: 'group',
                  args: { name: freeName('group', taken()), members: name },
                })
              }
            >
              New group
            </Item>
            <For each={otherGroups()}>
              {(group) => (
                <Item
                  onSelect={() =>
                    props.run({ name: 'group', args: { name: group, members: name } })
                  }
                >
                  {`Add to ${group}`}
                </Item>
              )}
            </For>
          </Show>
          <Show when={inGroup() !== null || kind === 'group'}>
            <Item onSelect={() => props.run({ name: 'ungroup', args: { members: name } })}>
              {kind === 'group' ? 'Ungroup' : 'Leave group'}
            </Item>
          </Show>
        </Group>
      </Show>
      <Show when={!isWhole}>
        <Group label="Atoms" wide>
          <Show
            when={kind === 'selection'}
            fallback={
              <Item
                onSelect={() =>
                  props.run({
                    name: 'select',
                    args: { name: CLICKED, selection: target.selection! },
                  })
                }
              >
                Select
              </Item>
            }
          >
            <Item onSelect={rename}>Rename…</Item>
          </Show>
          <Item
            title="Leaves these atoms where they are as well"
            onSelect={() =>
              props.run({
                name: 'create',
                args: { name: partName(), selection: target.selection! },
              })
            }
          >
            Copy to object
          </Item>
          <Item
            title="Takes these atoms out of the object they are in"
            onSelect={() =>
              props.run({
                name: 'extract',
                args: { name: partName(), selection: target.selection! },
              })
            }
          >
            Move to object
          </Item>
        </Group>
      </Show>
      <Show when={kind === 'object' && objects[0]?.unitCell !== null && objects[0]}>
        {(crystal) => (
          <Group label="Crystal" wide>
            <Item
              title="The box that repeats in all directions to make the crystal"
              onSelect={() =>
                props.run({
                  name: crystal().unitCell ? 'hide' : 'show',
                  args: { representation: 'cell', selection: name },
                })
              }
            >
              {crystal().unitCell ? 'Hide unit cell' : 'Unit cell'}
            </Item>
            <Item
              title={`Other copies in the crystal that come within ${NEIGHBOURS} Å, in a group of their own`}
              onSelect={() => {
                const group = freeName(`${name}_neighbours`, taken());
                const prefix = `${group}_`;
                void doAll([
                  {
                    name: 'symexp',
                    args: { prefix, object: name, selection: name, cutoff: String(NEIGHBOURS) },
                  },
                  { name: 'group', args: { name: group, members: `${prefix}*` } },
                  // So that the molecule itself stands out among them.
                  { name: 'color', args: { color: 'grey60', selection: group } },
                  { name: 'zoom', args: {} },
                ]);
              }}
            >
              Neighbours
            </Item>
          </Group>
        )}
      </Show>
      <Show when={kind === 'object' && objects.some(hasPolymer)}>
        <Group label="Compare" wide>
          <Item
            title="Lay it over another structure, or one of its chains over another"
            onSelect={() => {
              props.close();
              app.setFitting({ mobile: name, target: '' });
              app.analyse('compare');
            }}
          >
            Align…
          </Item>
          <Show when={objects.some(({ states }) => states > 1)}>
            <Item
              title="Lay its states over each other, and see what moves"
              onSelect={() => {
                props.close();
                app.analyse('ensemble');
              }}
            >
              States…
            </Item>
          </Show>
        </Group>
      </Show>
      <Group label="Polar contacts" wide>
        <Item
          title="Possible hydrogen bonds between its own atoms"
          onSelect={() => props.run(polarContacts(target.selection, false))}
        >
          Within it
        </Item>
        <Show when={!isWhole || (kind !== 'all' && app.objects().length > objects.length)}>
          <Item
            title="Possible hydrogen bonds with everything else that is shown"
            onSelect={() => props.run(polarContacts(target.selection, true))}
          >
            With the rest
          </Item>
        </Show>
      </Group>
      <Group label="Interactions" wide>
        <Item
          title="Of all types, with what is around it"
          onSelect={() =>
            props.run({ name: 'interactions', args: { selection1: target.selection ?? 'all' } })
          }
        >
          Find all types
        </Item>
        <Item
          title="Those that hold helices and sheets together"
          onSelect={() => props.run({ name: 'backbone_bonds', args: only(target) })}
        >
          Backbone bonds
        </Item>
      </Group>
      <Group label="Remove for good" wide>
        <Show when={isWhole && objects.some(({ waters }) => waters > 0)}>
          <Item
            onSelect={() => props.run({ name: 'remove', args: { selection: within('solvent') } })}
          >
            Waters
          </Item>
        </Show>
        <Show when={isWhole && objects.some(({ hydrogens }) => hydrogens)}>
          <Item
            onSelect={() => props.run({ name: 'remove', args: { selection: within('hydrogens') } })}
          >
            Hydrogens
          </Item>
        </Show>
        <Show when={!isWhole}>
          <Item
            danger
            onSelect={() => props.run({ name: 'remove', args: { selection: target.selection! } })}
          >
            These atoms
          </Item>
        </Show>
        <Show when={kind !== 'part'}>
          <Item danger onSelect={() => props.run({ name: 'delete', args: { name } })}>
            {
              {
                all: 'Delete everything',
                group: 'Delete group',
                object: 'Delete',
                selection: 'Only the name',
                part: '',
              }[kind]
            }
          </Item>
        </Show>
      </Group>
    </>
  );

  function partName(): string {
    const short = kind === 'part' ? name.replace(/\bchain /i, '') : `${name}_object`;
    return freeName(short.replace(/[^\p{L}\p{N}_]+/gu, '_'), taken());
  }
}

const hasPolymer = ({ parts }: ObjectSummary) =>
  parts.some((chain) => chain.parts.some(({ kind }) => kind === 'polymer'));

function ShowMenu(props: MenuProps) {
  const show = (name: 'show' | 'as', representation: string) =>
    props.run({ name, args: { representation, ...only(props.target) } });
  return (
    <>
      <Group label="Add">
        <For each={[...DRAWN, 'labels', ...cellIn(props.target)]}>
          {(one) => <Item onSelect={() => show('show', one)}>{labelOf(one)}</Item>}
        </For>
      </Group>
      <Group label="Only">
        <For each={DRAWN}>
          {(one) => <Item onSelect={() => show('as', one)}>{labelOf(one)}</Item>}
        </For>
      </Group>
    </>
  );
}

function HideMenu(props: MenuProps) {
  return (
    <div class="menu-grid">
      <For each={['everything', ...DRAWN, 'labels', ...cellIn(props.target)]}>
        {(representation) => (
          <Item
            onSelect={() =>
              props.run({ name: 'hide', args: { representation, ...only(props.target) } })
            }
          >
            {labelOf(representation)}
          </Item>
        )}
      </For>
    </div>
  );
}

/** The box of the crystal belongs to whole objects. */
function cellIn({ kind, objects }: Target): readonly string[] {
  const has = kind !== 'part' && kind !== 'selection';
  return has && objects.some(({ unitCell }) => unitCell !== null) ? ['cell'] : [];
}

function LabelMenu(props: MenuProps & { close: Close }) {
  // Labels of what is hidden, such as waters, would seem to be about something else.
  const selection = () => visible(props.target.selection);
  return (
    <LabelChoices
      selection={selection()}
      clear={props.target.selection}
      run={(command) => props.run(command)}
      close={() => props.close()}
    />
  );
}
