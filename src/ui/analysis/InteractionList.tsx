import { createMemo, createSignal, For, Show } from 'solid-js';
import { describeAtoms, shortResidue } from '../../analysis/names';
import type { Interaction, InteractionSummary } from '../../engine';
import { INTERACTION_NAMES } from '../../engine/interactions';
import { type Scope } from '../../state/analysis';
import { useApp } from '../../state/app';
import { Button, IconButton } from '../primitives/Button';
import { SaveButtons } from './Figure';
import { KindToggles } from './KindToggles';
import { ResidueTable } from './ResidueTable';
import { ScopeSelect } from './ScopeSelect';

/** Everything that was found, and ways to find more (E10-S1, E10-S5). */
export function InteractionList(props: { selection: string; scopes: readonly Scope[] }) {
  const app = useApp();
  const [others, setOthers] = createSignal('');
  const [list, setList] = createSignal<string | null>(null);
  const partners = (): readonly Scope[] => [
    { selection: '', label: 'What is around it' },
    ...props.scopes.filter(({ selection }) => selection !== ''),
  ];
  const partner = () =>
    partners().some(({ selection }) => selection === others()) ? others() : '';
  const find = () => {
    const selection1 = props.selection || 'all';
    const args = partner() ? { selection1, selection2: partner() } : { selection1 };
    void app.do({ name: 'interactions', args });
  };
  const open = () =>
    app.interactions().find(({ name }) => name === list()) ?? app.interactions().at(-1);

  return (
    <>
      <section class="analysis-part" aria-label="Find interactions">
        <div class="scope-pair">
          <ScopeSelect
            label="Interactions with"
            scopes={partners()}
            value={partner()}
            onChange={setOthers}
          />
          <Button onClick={find}>Find interactions</Button>
        </div>
        <Button
          onClick={() =>
            void app.do({
              name: 'backbone_bonds',
              args: props.selection ? { selection: props.selection } : {},
            })
          }
        >
          Find backbone hydrogen bonds
        </Button>
      </section>
      <For each={app.interactions()} keyed={({ name }) => name}>
        {(set) => (
          <section class="analysis-part" aria-label={set().name}>
            <header>
              <h3>{set().name}</h3>
              <Show when={open()?.name !== set().name}>
                <Button onClick={() => setList(set().name)}>List</Button>
              </Show>
              <IconButton
                icon={set().enabled ? 'eye' : 'eyeOff'}
                label={`${set().enabled ? 'Hide' : 'Show'} ${set().name}`}
                onClick={() =>
                  void app.do({
                    name: set().enabled ? 'disable' : 'enable',
                    args: { name: set().name },
                  })
                }
              />
              <IconButton
                icon="close"
                label={`Delete ${set().name}`}
                onClick={() => void app.do({ name: 'delete', args: { name: set().name } })}
              />
            </header>
            <KindToggles set={set()} />
            <Show when={open()?.name === set().name}>
              <Listed set={set()} />
            </Show>
          </section>
        )}
      </For>
      <Show when={app.interactions().length === 0}>
        <p>Nothing has been looked for yet.</p>
      </Show>
    </>
  );
}

function Listed(props: { set: InteractionSummary }) {
  const app = useApp();
  const found = createMemo(() => {
    const { name, kinds } = props.set;
    const shown = new Set(kinds.flatMap((one) => (one.shown ? [one.kind] : [])));
    const all = app.ask((engine) => engine.interactionList(name)) ?? [];
    return all.filter(({ kind }) => shown.has(kind));
  });
  const end = (one: Interaction, side: 'from' | 'to') =>
    `${shortResidue(one[side])} ${describeAtoms(one[side], one.kind)}`;
  return (
    <>
      <ResidueTable
        label={`Interactions in ${props.set.name}`}
        columns={['Between', 'And', 'Type', 'Å']}
        numbers={1}
        rows={found().map((one, i) => ({
          key: String(i),
          residues: [one.from, one.to],
          cells: [
            end(one, 'from'),
            end(one, 'to'),
            INTERACTION_NAMES[one.kind],
            one.distance.toFixed(1),
          ],
        }))}
      />
      <SaveButtons
        name={props.set.name}
        table={{ table: 'interactions', selection: props.set.name }}
      />
    </>
  );
}
