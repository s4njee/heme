import { createSignal, For, Show } from 'solid-js';
import type { AssemblySummary, ObjectSummary } from '../engine';
import { useApp } from '../state/app';
import { count } from '../util/text';
import { CLICKED } from '../state/picking';
import { Button, IconButton } from './primitives/Button';
import { Term } from './learn/Term';

/** Choices that a file offers: its biological assemblies and alternate locations. */
export function ObjectOptions() {
  const app = useApp();
  const [open, setOpen] = createSignal(true);
  const object = () =>
    app
      .objects()
      .findLast((o) => o.enabled && (o.assemblies.length > 0 || o.alternates.length > 0));
  return (
    <Show when={object()}>
      {(shown) => (
        <section
          class={['options', { 'options-closed': !open() }]}
          aria-label={`Options for ${shown().name}`}
        >
          <IconButton
            icon={open() ? 'close' : 'sliders'}
            label={`${open() ? 'Close' : 'Show'} options for ${shown().name}`}
            tooltip="start"
            onClick={() => setOpen(!open())}
          />
          <Show when={open()}>
            <Show when={shown().assemblies.length > 0}>
              <AssemblySelector object={shown()} />
            </Show>
            <Show when={shown().alternates.length > 0}>
              <AlternateSelector object={shown()} />
            </Show>
          </Show>
        </section>
      )}
    </Show>
  );
}

function AssemblySelector(props: { object: ObjectSummary }) {
  const app = useApp();
  return (
    <>
      <div class="options-row">
        <select
          aria-label="Assembly"
          onChange={(event) =>
            void app.do({
              name: 'set',
              args: {
                name: 'assembly',
                value: event.currentTarget.value,
                selection: props.object.name,
              },
            })
          }
        >
          <option value="off" selected={props.object.assembly === null}>
            Asymmetric unit
          </option>
          <For each={props.object.assemblies} keyed={(assembly) => assembly.id}>
            {(assembly) => (
              <option value={assembly().id} selected={props.object.assembly === assembly().id}>
                {nameOf(assembly())}
              </option>
            )}
          </For>
        </select>
      </div>
      <Show when={(props.object.copies ?? 1) > 1}>
        <Button
          onClick={() =>
            void app.do({ name: 'color', args: { color: 'by copy', selection: props.object.name } })
          }
        >
          {`Colour each of the ${props.object.copies} copies`}
        </Button>
      </Show>
      <p>
        <Show
          when={props.object.assembly === null}
          fallback={
            <>
              The <Term name="biological-assembly">biological assembly</Term>
              {`, which is how the molecule is thought to work in the cell: ${count(props.object.chainCount, 'chain')}.`}
            </>
          }
        >
          The <Term name="asymmetric-unit">asymmetric unit</Term> is the part of the crystal that
          the file lists. Repeating it builds the whole crystal.
        </Show>
      </p>
    </>
  );
}

function AlternateSelector(props: { object: ObjectSummary }) {
  const app = useApp();
  return (
    <>
      <div class="options-row">
        <select
          aria-label="Alternate locations"
          value={props.object.drawing.alternate}
          onChange={(event) => {
            const { value } = event.currentTarget;
            const { name } = props.object;
            void app.do({ name: 'set', args: { name: 'altloc', value, selection: name } });
          }}
        >
          <option value="all">All alternate locations</option>
          <For each={props.object.alternates}>
            {(id) => <option value={id}>Location {id}</option>}
          </For>
        </select>
        <Button
          onClick={() => {
            const selection = `${props.object.name} and byres not alt ""`;
            void app.do({ name: 'select', args: { name: CLICKED, selection } });
          }}
        >
          Mark
        </Button>
      </div>
      <p>
        {count(props.object.alternateResidues, 'residue')} have{' '}
        <Term name="alternate-location">alternate locations</Term>: atoms that were seen in more
        than one place. Sticks and spheres show them.
      </p>
    </>
  );
}

function nameOf({ id, form }: AssemblySummary): string {
  return `Biological assembly ${id}${form ? `, ${form}` : ''}`;
}
