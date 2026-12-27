import { createMemo, createSignal, For, Show } from 'solid-js';
import type { ObjectSummary } from '../../engine';
import type { Scope } from '../../state/analysis';
import { useApp } from '../../state/app';
import { Button } from '../primitives/Button';
import { createAnswer } from './asked';
import { Profile } from './Profile';
import { ScopeSelect } from './ScopeSelect';

/** What stays the same over the states of an object, and what moves (E11-S6). */
export function Ensemble() {
  const app = useApp();
  const [chosen, setChosen] = createSignal('');
  const all = createMemo(() =>
    app.objects().filter(({ enabled, states }) => enabled && states > 1),
  );
  const object = () => all().find(({ name }) => name === chosen()) ?? all()[0];
  return (
    <Show
      when={object()}
      fallback={
        <p>
          Nothing here has more than one state. Structures from NMR do, such as 1D3Z, which has ten
          of ubiquitin.
        </p>
      }
    >
      {(shown) => (
        <>
          <Show when={all().length > 1}>
            <label class="scope scope-named">
              <span>Of</span>
              <ScopeSelect
                label="Which object"
                scopes={all().map(({ name }) => ({ selection: name, label: name }))}
                value={shown().name}
                onChange={setChosen}
              />
            </label>
          </Show>
          <Fit object={shown()} />
          <Fluctuations object={shown()} />
        </>
      )}
    </Show>
  );
}

function Fit(props: { object: ObjectSummary }) {
  const app = useApp();
  const [chosen, setChosen] = createSignal('');
  const [reference, setReference] = createSignal(1);
  /** What there is to fit by. A core is easiest to choose in the sequence viewer. */
  const cores = createMemo((): Scope[] => {
    const { name } = props.object;
    return [
      { selection: `${name} and backbone`, label: 'The whole backbone' },
      { selection: `${name} and backbone and ss h+s`, label: 'Helices and strands' },
      ...app
        .selections()
        .filter(({ atoms }) => atoms > 0)
        .map((one) => ({
          selection: `${name} and ${one.name} and backbone`,
          label: `Selection ${one.name}`,
        })),
    ];
  });
  const core = () => cores().find(({ selection }) => selection === chosen()) ?? cores()[0]!;
  const state = () => Math.min(reference(), props.object.states);
  return (
    <>
      <label class="scope scope-named">
        <span>Fit by</span>
        <ScopeSelect
          label="Which part to fit"
          scopes={cores()}
          value={core().selection}
          onChange={setChosen}
        />
      </label>
      <label class="scope scope-named">
        <span>Onto</span>
        <select
          aria-label="Which state stays"
          onChange={(event) => setReference(Number(event.currentTarget.value))}
        >
          <For each={Array.from({ length: props.object.states }, (_, i) => i + 1)}>
            {(one) => (
              <option value={one} selected={one === state()}>
                {`State ${one}`}
              </option>
            )}
          </For>
        </select>
      </label>
      <div class="analysis-actions">
        <Button
          primary
          onClick={() =>
            void app.do({
              name: 'intra_fit',
              args: { selection: core().selection, state: String(state()) },
            })
          }
        >
          Fit the states
        </Button>
        <Button
          onClick={() =>
            void app.do({
              name: 'set',
              args: {
                name: 'all_states',
                value: props.object.allStates ? 'off' : 'on',
                selection: props.object.name,
              },
            })
          }
        >
          {props.object.allStates ? 'Show one state' : 'Show all states'}
        </Button>
      </div>
      <p class="note">
        To fit by a core of your own, drag over it in the sequence viewer first. It is listed here
        as a selection then.
      </p>
    </>
  );
}

function Fluctuations(props: { object: ObjectSummary }) {
  const app = useApp();
  const found = createAnswer(
    app,
    () => props.object.name,
    (engine, name) => engine.fluctuations(name),
  );
  const values = createMemo(() =>
    (found().value ?? []).map((residue) => ({ residue, value: residue.rmsf })),
  );
  const mean = () => values().reduce((sum, { value }) => sum + value, 0) / values().length;
  return (
    <Show
      when={values().length > 0}
      fallback={
        <p>
          {found().problem ||
            (found().value ? 'There is no protein or nucleic acid in it.' : 'Reading the states…')}
        </p>
      }
    >
      <dl class="figures">
        <div>
          <dt>Mean RMSF</dt>
          <dd>{`${mean().toFixed(2)} Å`}</dd>
        </div>
        <div>
          <dt>States</dt>
          <dd>{props.object.states}</dd>
        </div>
      </dl>
      <Profile
        label="RMSF along the sequence"
        name="rmsf"
        table={{ table: 'rmsf', selection: props.object.name }}
        values={values()}
        format={(value) => `RMSF ${value.toFixed(2)} Å`}
      />
      <p class="note">
        How far each residue strays from its mean place over all states, in ångströms, as they lie
        now. High where the chain is flexible, or where the experiment says little.
      </p>
    </Show>
  );
}
