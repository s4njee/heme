import { For, Show } from 'solid-js';
import { describeSelection } from '../commands/registry';
import { type AtomInfo, GRANULARITIES, type Granularity } from '../engine';
import { useApp } from '../state/app';
import { count } from '../util/text';

export function StatusBar() {
  const app = useApp();
  const totals = () => {
    const shown = app.objects().filter((object) => object.enabled);
    const sum = (pick: (object: (typeof shown)[number]) => number) =>
      shown.reduce((total, object) => total + pick(object), 0);
    return [
      count(
        sum((o) => o.atoms),
        'atom',
      ),
      count(
        sum((o) => o.residues),
        'residue',
      ),
      count(
        sum((o) => o.chainCount),
        'chain',
      ),
    ].join(' · ');
  };
  /** While the pointer is on nothing: what is selected, or what to do. */
  const idle = () => {
    if (app.objects().length === 0) return '';
    const active = app.selections().find((selection) => selection.active);
    return active ? describeSelection(active) : 'Point at the structure to identify a residue';
  };
  return (
    <footer class="status-bar">
      <span class="status-atom">
        <Show when={app.hover()} fallback={idle()}>
          {(atom) => <>{describe(atom())}</>}
        </Show>
      </span>
      <Show when={app.objects().length > 0}>
        <Show when={app.view()}>{(view) => <ClickSelects granularity={view().granularity} />}</Show>
        <span>{totals()}</span>
      </Show>
    </footer>
  );
}

function ClickSelects(props: { granularity: Granularity }) {
  const app = useApp();
  return (
    <label class="status-choice">
      Click selects
      <select
        onChange={(event) => {
          const { value } = event.currentTarget;
          void app.do({ name: 'set', args: { name: 'mouse_selection_mode', value } });
        }}
      >
        <For each={GRANULARITIES}>
          {(option) => (
            <option value={option} selected={props.granularity === option}>
              {`${option}s`}
            </option>
          )}
        </For>
      </select>
    </label>
  );
}

function describe(atom: AtomInfo): string {
  const residue = `${atom.residueName} ${atom.residueNumber}`.trim();
  const copy = atom.copy === null ? '' : `copy ${atom.copy}`;
  return [
    atom.object,
    copy,
    `chain ${atom.chain}`,
    residue,
    atom.atomName,
    describeAlternates(atom),
  ]
    .filter(Boolean)
    .join(' › ');
}

/** Flags residues that were seen in more than one place. */
function describeAlternates({ alternate, alternates }: AtomInfo): string {
  if (alternate) return `location ${alternate} of ${alternates.join(', ')}`;
  return alternates.length > 0 ? `alternate locations ${alternates.join(', ')}` : '';
}
