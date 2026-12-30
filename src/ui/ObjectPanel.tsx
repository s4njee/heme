import { createSignal, For, Show } from 'solid-js';
import type {
  ChainSummary,
  DensitySummary,
  InteractionSummary,
  MeasurementSummary,
  ObjectSummary,
  PartSummary,
  SelectionSummary,
} from '../engine';
import { levelText } from '../engine/density';
import type { Command } from '../commands/types';
import { useApp } from '../state/app';
import { type Entry, entriesOf, type Movable, moveNextTo, type Place } from '../state/arrange';
import { CLICKED } from '../state/picking';
import { count } from '../util/text';
import { KindToggles } from './analysis/KindToggles';
import { Swatches } from './ColorChoices';
import { formatValue } from '../commands/measured';
import { PopoverButton } from './primitives/Menu';
import { PanelRow } from './PanelRow';
import { RowMenus, type Target } from './RowMenus';
import { MovementControls, StateControls } from './StateControls';

type Obj = ObjectSummary;

/** Every object and named selection, each with PyMOL's five menus. */
export function ObjectPanel() {
  const app = useApp();
  const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = createSignal<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [dragged, setDragged] = createSignal<Movable | null>(null);

  const toggled = (set: ReadonlySet<string>, name: string) =>
    new Set(set.has(name) ? [...set].filter((one) => one !== name) : [...set, name]);
  const run = (...commands: Command[]) => {
    for (const command of commands) void app.do(command);
  };
  const switchTo = (name: string, on: boolean) =>
    run({ name: on ? 'enable' : 'disable', args: { name } });
  const removing = (name: string, label = `Remove ${name}`) => ({
    remove: { label, onRemove: () => run({ name: 'delete', args: { name } }) },
  });
  const naming = (name: string) => ({
    renaming: renaming() === name,
    onRename(to: string | null) {
      setRenaming(null);
      if (to && to !== name) run({ name: 'set_name', args: { old_name: name, new_name: to } });
    },
  });
  const moving = (row: Movable) => ({
    accepts: (): readonly Place[] => {
      const item = dragged();
      if (!item || (item.kind === row.kind && item.name === row.name)) return [];
      return row.kind === 'group' && item.kind === 'object'
        ? ['before', 'into', 'after']
        : ['before', 'after'];
    },
    onDrag: (on: boolean) => setDragged(on ? row : null),
    onDrop: (place: Place) => run(...moveNextTo(dragged()!, row, place, app.objects())),
  });

  const all = (): Target => ({
    kind: 'all',
    name: 'all',
    selection: undefined,
    objects: app.objects(),
  });
  const anyOn = (objects: readonly Obj[]) => objects.some(({ enabled }) => enabled);

  return (
    <>
      <section aria-labelledby="objects-heading">
        <h2 id="objects-heading">Objects</h2>
        <Show
          when={app.objects().length > 0}
          fallback={<p class="sidebar-empty">Nothing loaded yet.</p>}
        >
          <ul>
            <PanelRow
              name="all"
              detail={count(app.objects().length, 'object')}
              on={anyOn(app.objects())}
              onToggle={() => switchTo('all', !anyOn(app.objects()))}
              {...removing('all', 'Remove everything')}
              menus={<RowMenus target={all()} onRename={() => {}} />}
            />
            <For each={entriesOf(app.objects())} keyed={(entry) => `${entry.kind}/${entry.name}`}>
              {(entry) => <EntryRows entry={entry()} />}
            </For>
          </ul>
        </Show>
      </section>
      <Show when={app.selections().length > 0}>
        <section aria-labelledby="selections-heading">
          <h2 id="selections-heading">Selections</h2>
          <ul>
            <For each={app.selections()} keyed={(selection) => selection.name}>
              {(selection) => <SelectionRow selection={selection()} />}
            </For>
          </ul>
        </section>
      </Show>
      <Show when={app.measurements().length > 0}>
        <section aria-labelledby="measurements-heading">
          <h2 id="measurements-heading">Measurements</h2>
          <ul>
            <For each={app.measurements()} keyed={(one) => one.name}>
              {(one) => <MeasurementRow measurement={one()} />}
            </For>
          </ul>
        </section>
      </Show>
      <Show when={app.interactions().length > 0}>
        <section aria-labelledby="interactions-heading">
          <h2 id="interactions-heading">Interactions</h2>
          <ul>
            <For each={app.interactions()} keyed={(one) => one.name}>
              {(one) => <InteractionRow set={one()} />}
            </For>
          </ul>
        </section>
      </Show>
      <Show when={app.densities().length > 0}>
        <section aria-labelledby="densities-heading">
          <h2 id="densities-heading">Density maps</h2>
          <ul>
            <For each={app.densities()} keyed={(one) => one.name}>
              {(one) => <DensityRow density={one()} />}
            </For>
          </ul>
        </section>
      </Show>
    </>
  );

  /** Makes the entries of a row's menu, which close it. */
  function itemFor(close: () => void) {
    return (label: string, onSelect: () => void, danger = false) => (
      <button
        type="button"
        role="menuitem"
        tabindex={-1}
        class={{ danger }}
        onClick={() => {
          close();
          onSelect();
        }}
      >
        {label}
      </button>
    );
  }

  function DensityRow(props: { density: DensitySummary }) {
    const name = () => props.density.name;
    return (
      <PanelRow
        name={name()}
        detail={`${props.density.map === 'fo-fc' ? '±' : ''}${levelText(props.density)}`}
        icon="measure"
        on={props.density.enabled}
        onToggle={() => switchTo(name(), !props.density.enabled)}
        {...naming(name())}
        {...removing(name())}
        menus={
          <PopoverButton icon="more" label={`Actions for ${name()}`} class="row-menu">
            {(close) => {
              const item = itemFor(close);
              return (
                <>
                  {item('Level and explanation', () => app.analyse('density'))}
                  {item('Rename…', () => setRenaming(name()))}
                  {item('Delete', () => run({ name: 'delete', args: { name: name() } }), true)}
                </>
              );
            }}
          </PopoverButton>
        }
      />
    );
  }

  function InteractionRow(props: { set: InteractionSummary }) {
    const name = () => props.set.name;
    const total = () => props.set.kinds.reduce((sum, one) => sum + (one.shown ? one.count : 0), 0);
    return (
      <PanelRow
        name={name()}
        detail={`× ${total().toLocaleString('en-US')}`}
        icon="measure"
        on={props.set.enabled}
        onToggle={() => switchTo(name(), !props.set.enabled)}
        {...naming(name())}
        {...removing(name())}
        menus={
          <PopoverButton icon="more" label={`Actions for ${name()}`} class="row-menu">
            {(close) => {
              const item = itemFor(close);
              return (
                <>
                  <KindToggles set={props.set} />
                  {item('List them', () => app.analyse('interactions'))}
                  {item('Rename…', () => setRenaming(name()))}
                  {item('Delete', () => run({ name: 'delete', args: { name: name() } }), true)}
                </>
              );
            }}
          </PopoverButton>
        }
      />
    );
  }

  function MeasurementRow(props: { measurement: MeasurementSummary }) {
    const name = () => props.measurement.name;
    return (
      <PanelRow
        name={name()}
        detail={valueOf(props.measurement)}
        icon="measure"
        on={props.measurement.enabled}
        onToggle={() => switchTo(name(), !props.measurement.enabled)}
        {...naming(name())}
        {...removing(name())}
        menus={
          <PopoverButton icon="more" label={`Actions for ${name()}`} class="row-menu">
            {(close) => {
              const item = itemFor(close);
              const { labels } = props.measurement.dashes;
              return (
                <>
                  <Swatches
                    onPick={(value) => {
                      close();
                      const args = { name: 'dash_color', value, selection: name() };
                      run({ name: 'set', args });
                    }}
                  />
                  {item(labels ? 'Hide the values' : 'Show the values', () =>
                    run({
                      name: labels ? 'hide' : 'show',
                      args: { representation: 'labels', selection: name() },
                    }),
                  )}
                  {item('Rename…', () => setRenaming(name()))}
                  {item('Delete', () => run({ name: 'delete', args: { name: name() } }), true)}
                </>
              );
            }}
          </PopoverButton>
        }
      />
    );
  }

  function EntryRows(props: { entry: Entry<Obj> }) {
    return (
      <Show
        when={props.entry.kind === 'group' && props.entry}
        fallback={<ObjectRows object={(props.entry as Entry<Obj> & { object: Obj }).object} />}
      >
        {(group) => (
          <>
            <PanelRow
              name={group().name}
              detail={count(group().members.length, 'object')}
              on={anyOn(group().members)}
              onToggle={() => switchTo(group().name, !anyOn(group().members))}
              expanded={!closed().has(group().name)}
              onExpand={() => setClosed(toggled(closed(), group().name))}
              {...naming(group().name)}
              {...removing(group().name)}
              move={moving({ kind: 'group', name: group().name })}
              menus={
                <RowMenus
                  target={{
                    kind: 'group',
                    name: group().name,
                    selection: group().name,
                    objects: group().members,
                  }}
                  onRename={() => setRenaming(group().name)}
                />
              }
            />
            <Show when={!closed().has(group().name)}>
              <For each={group().members} keyed={(member) => member.name}>
                {(member) => <ObjectRows object={member()} level={1} />}
              </For>
            </Show>
          </>
        )}
      </Show>
    );
  }

  function ObjectRows(props: { object: Obj; level?: number }) {
    const name = () => props.object.name;
    const level = () => props.level ?? 0;
    return (
      <>
        <PanelRow
          name={name()}
          detail={badgeOf(props.object)}
          summary={summaryOf(props.object)}
          description={props.object.title}
          level={level()}
          on={props.object.enabled}
          onToggle={() => switchTo(name(), !props.object.enabled)}
          expanded={open().has(name())}
          onExpand={() => setOpen(toggled(open(), name()))}
          {...naming(name())}
          {...removing(name())}
          move={moving({ kind: 'object', name: name() })}
          menus={
            <RowMenus
              target={{
                kind: 'object',
                name: name(),
                selection: name(),
                objects: [props.object],
              }}
              onRename={() => setRenaming(name())}
            />
          }
        />
        <Show when={props.object.states > 1}>
          <li class="row-extra" style={{ '--level': level() }}>
            <Show when={props.object.between} fallback={<StateControls object={props.object} />}>
              <MovementControls object={props.object} />
            </Show>
          </li>
        </Show>
        <Show when={open().has(name())}>
          <For each={copiesOf(props.object)}>
            {(copy) => <CopyRow object={props.object} copy={copy} level={level() + 1} />}
          </For>
          <For each={props.object.parts} keyed={(chain) => chain.id}>
            {(chain) => <ChainRows object={props.object} chain={chain()} level={level() + 1} />}
          </For>
        </Show>
      </>
    );
  }

  /** One of the copies that make up an assembly. Its colours can differ from the others'. */
  function CopyRow(props: { object: Obj; copy: number; level: number }) {
    const selection = () => `${props.object.name} and copy ${props.copy}`;
    return (
      <PanelRow
        name={`Copy ${props.copy}`}
        label={`Select copy ${props.copy} of ${props.object.name}`}
        icon="select"
        level={props.level}
        on={props.object.enabled}
        onToggle={() => run({ name: 'select', args: { name: CLICKED, selection: selection() } })}
        menus={
          <RowMenus
            target={{
              kind: 'part',
              name: `${props.object.name} copy ${props.copy}`,
              selection: selection(),
              objects: [props.object],
            }}
            onRename={() => {}}
          />
        }
      />
    );
  }

  function ChainRows(props: { object: Obj; chain: ChainSummary; level: number }) {
    const single = () => props.chain.parts.length === 1;
    const polymer = () => props.chain.parts.find(({ kind }) => kind === 'polymer');
    return (
      <>
        <PartRow
          object={props.object}
          name={`Chain ${props.chain.id}`}
          detail={
            polymer()
              ? count(polymer()!.residues, 'residue')
              : single()
                ? detailOf(props.chain.parts[0]!, true)
                : ''
          }
          selection={props.chain.selection}
          parts={props.chain.parts}
          level={props.level}
        />
        <Show when={!single()}>
          <For each={props.chain.parts} keyed={(part) => part.selection}>
            {(part) => (
              <PartRow
                object={props.object}
                name={part().label}
                chain={props.chain.id}
                detail={detailOf(part(), false)}
                selection={part().selection}
                parts={[part()]}
                level={props.level + 1}
              />
            )}
          </For>
        </Show>
      </>
    );
  }

  function PartRow(props: {
    object: Obj;
    name: string;
    chain?: string;
    detail: string;
    selection: string;
    parts: readonly PartSummary[];
    level: number;
  }) {
    const selection = () => `${props.object.name} and ${props.selection}`;
    const shown = () => props.parts.some((part) => part.shown);
    const called = () =>
      [props.object.name, props.chain && `chain ${props.chain}`, props.name]
        .filter(Boolean)
        .join(' ');
    return (
      <PanelRow
        name={props.name}
        label={called()}
        detail={props.detail}
        level={props.level}
        on={props.object.enabled && shown()}
        onToggle={() => {
          if (shown()) {
            const representation = 'everything';
            run({ name: 'hide', args: { representation, selection: selection() } });
          } else run(...showing(props.object, props.parts));
        }}
        menus={
          <RowMenus
            target={{
              kind: 'part',
              name: called(),
              selection: selection(),
              objects: [props.object],
              ligand:
                props.parts.length === 1 &&
                /^(ligand|ion)$/.test(props.parts[0]!.kind) &&
                props.parts[0]!.residues === 1,
            }}
            onRename={() => {}}
          />
        }
      />
    );
  }

  function SelectionRow(props: { selection: SelectionSummary }) {
    const name = () => props.selection.name;
    return (
      <PanelRow
        name={name()}
        detail={count(props.selection.atoms, 'atom')}
        icon="select"
        on={props.selection.active}
        onToggle={() => switchTo(name(), !props.selection.active)}
        {...naming(name())}
        {...removing(name())}
        menus={
          <RowMenus
            target={{
              kind: 'selection',
              name: name(),
              selection: name(),
              objects: app.objects(),
            }}
            onRename={() => setRenaming(name())}
          />
        }
      />
    );
  }
}

/** The numbers of an assembly's copies, unless there are too many to list, as in a virus. */
const copiesOf = ({ copies = 1 }: Obj): readonly number[] =>
  copies > 1 && copies <= MOST_COPIES ? Array.from({ length: copies }, (_, i) => i + 1) : [];
const MOST_COPIES = 24;

/** How parts look when they come back: like the rest of their object, or as when it was opened. */
function showing({ name, polymerRepresentations }: Obj, parts: readonly PartSummary[]): Command[] {
  const usual = {
    polymer: polymerRepresentations[0] ?? 'cartoon',
    ligand: 'sticks',
    ion: 'spheres',
    water: 'nb_spheres',
  } as const;
  // Waters would crowd a chain; they have a row of their own.
  const wanted = parts.length > 1 ? parts.filter(({ kind }) => kind !== 'water') : parts;
  return wanted.map(({ kind, selection }) => ({
    name: 'show',
    args: { representation: usual[kind], selection: `${name} and ${selection}` },
  }));
}

function valueOf({ kind, values }: MeasurementSummary): string {
  if (values.length === 0) return 'not here';
  if (values.length > 1) return `× ${values.length}`;
  return formatValue({ kind, value: values[0]! });
}

function badgeOf({ experiment }: Obj): string {
  if (!experiment) return '';
  const { method, resolution } = experiment;
  return resolution === null ? method : `${method} ${Number(resolution.toFixed(2))} Å`;
}

function summaryOf({ states, chainCount, residues, atoms, ligands }: Obj): string {
  const most = 3;
  const more = ligands.length > most ? ` +${ligands.length - most}` : '';
  return [
    states > 1 && count(states, 'state'),
    chainCount > 0 && count(chainCount, 'chain'),
    chainCount > 0 ? count(residues, 'residue') : count(atoms, 'atom'),
    chainCount > 0 && ligands.length > 0 && ligands.slice(0, most).join(', ') + more,
  ]
    .filter(Boolean)
    .join(' · ');
}

function detailOf({ kind, label, residues }: PartSummary, alone: boolean): string {
  if (kind === 'polymer') return count(residues, 'residue');
  if (alone) return residues > 1 ? `${label} × ${residues}` : label;
  return residues > 1 ? `× ${residues.toLocaleString('en-US')}` : '';
}
