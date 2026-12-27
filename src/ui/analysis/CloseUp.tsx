import { createMemo, createSignal, For, Show } from 'solid-js';
import { describeResidue, joinTitles, shortResidue } from '../../analysis/names';
import type { FocusResidue, FocusSummary, ResidueRef } from '../../engine';
import { INTERACTION_NAMES } from '../../engine/interactions';
import { ligandsIn, scopesOf, selectionOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { Button } from '../primitives/Button';
import { ask } from './asked';
import { SaveButtons } from './Figure';
import { KindToggles } from './KindToggles';
import { LigandDrawing } from './LigandDrawing';
import { ResidueTable } from './ResidueTable';
import { ScopeSelect } from './ScopeSelect';

/** A list to choose from has to end somewhere. */
const MOST_LIGANDS = 60;

/** A ligand with what holds it, or where two chains touch (E10-S2, S3, S8). */
export function CloseUp() {
  const app = useApp();
  return (
    <>
      <Show when={app.focused()}>{(focus) => <Focused focus={focus()} />}</Show>
      <Chooser />
    </>
  );
}

function Focused(props: { focus: FocusSummary }) {
  const app = useApp();
  const diagram = createMemo(() => {
    const { focus } = props;
    return focus.kind === 'ligand' ? (app.ask((engine) => engine.diagram()) ?? null) : null;
  });
  // The set that belongs to a close-up has its interactions, whatever it is called by now.
  const set = () => {
    const name = props.focus.interactions[0]?.name;
    return app.interactions().find((one) => one.name === name);
  };
  const title = () => joinTitles(props.focus.titles);
  return (
    <section class="analysis-part" aria-label={title()}>
      <header>
        <h3>{title()}</h3>
        <Button onClick={() => void app.do({ name: 'unfocus', args: {} })}>Done</Button>
      </header>
      <Show when={props.focus.buried}>
        {(buried) => (
          <dl class="figures">
            <div>
              <dt>Interface area</dt>
              <dd>{`${Math.round(buried() / 2).toLocaleString('en-US')} Å²`}</dd>
            </div>
            <div>
              <dt>Hidden from water</dt>
              <dd>{`${Math.round(buried()).toLocaleString('en-US')} Å²`}</dd>
            </div>
          </dl>
        )}
      </Show>
      <Show when={diagram()}>
        {(drawing) => <LigandDrawing diagram={drawing()} title={title()} />}
      </Show>
      <Show when={set()} fallback={<p>No interactions were found.</p>}>
        {(one) => <KindToggles set={one()} />}
      </Show>
      <Show
        when={props.focus.kind === 'interface'}
        fallback={<Residues label="Residues around it" residues={props.focus.residues} />}
      >
        <For each={props.focus.titles}>
          {(name, side) => (
            <Residues
              label={name}
              buried
              residues={props.focus.residues.filter((one) => one.side === side())}
            />
          )}
        </For>
      </Show>
      <SaveButtons
        name={props.focus.kind === 'ligand' ? 'contacts' : 'interface'}
        table={{ table: 'focus', selection: '' }}
      />
    </section>
  );
}

function Residues(props: { label: string; buried?: boolean; residues: readonly FocusResidue[] }) {
  const sorted = () =>
    props.buried
      ? [...props.residues].sort((a, b) => b.buried - a.buried)
      : [...props.residues].sort((a, b) => a.distance - b.distance);
  return (
    <>
      <h4>
        {props.buried
          ? `${props.label}: ${count(props.residues.length, 'residue')}`
          : `${count(props.residues.length, 'residue')} around it`}
      </h4>
      <Show when={props.residues.length > 0}>
        <ResidueTable
          label={props.label}
          columns={['Residue', 'Interactions', props.buried ? 'Hidden' : 'Closest']}
          numbers={1}
          rows={sorted().map((one) => ({
            key: `${one.object}/${one.copy}/${one.atom}`,
            residues: [one],
            cells: [
              shortResidue(one),
              one.kinds.map((kind) => INTERACTION_NAMES[kind]).join(', '),
              props.buried ? `${one.buried.toFixed(0)} Å²` : `${one.distance.toFixed(1)} Å`,
            ],
          }))}
        />
      </Show>
    </>
  );
}

/** Ligands to look at, and pairs of chains. */
function Chooser() {
  const app = useApp();
  const ligands = createMemo<readonly ResidueRef[]>(() => {
    const wanted = ligandsIn(app.objects());
    return wanted ? (ask(app, (engine) => engine.residues(wanted)).value ?? []) : [];
  });
  const chains = createMemo(() =>
    scopesOf(app.objects(), app.selections()).filter(({ selection }) => selection !== ''),
  );
  const sides = () => chains().filter(({ label }) => /, chain |^Selection /.test(label));
  const [chosen, setChosen] = createSignal<readonly [string, string]>(['', '']);
  const side = (at: 0 | 1) => {
    const known = sides().some(({ selection }) => selection === chosen()[at]);
    return known ? chosen()[at] : (sides()[at]?.selection ?? '');
  };
  return (
    <>
      <Show when={ligands().length > 0}>
        <section class="analysis-part" aria-label="Ligands">
          <h3>Look at a ligand</h3>
          <div class="choices">
            <For each={ligands().slice(0, MOST_LIGANDS)} keyed={selectionOf}>
              {(ligand) => (
                <button
                  type="button"
                  title={describeResidue(ligand(), true)}
                  onClick={() =>
                    void app.do({ name: 'focus', args: { selection: selectionOf(ligand()) } })
                  }
                >
                  {shortResidue(ligand())}
                </button>
              )}
            </For>
          </div>
        </section>
      </Show>
      <Show when={sides().length > 1}>
        <section class="analysis-part" aria-label="Interface">
          <h3>Look at an interface</h3>
          <div class="scope-pair">
            <ScopeSelect
              label="One side"
              scopes={sides()}
              value={side(0)}
              onChange={(one) => setChosen([one, side(1)])}
            />
            <ScopeSelect
              label="Other side"
              scopes={sides()}
              value={side(1)}
              onChange={(one) => setChosen([side(0), one])}
            />
            <Button
              disabled={side(0) === side(1)}
              onClick={() =>
                void app.do({
                  name: 'interface',
                  args: { selection1: side(0), selection2: side(1) },
                })
              }
            >
              Show
            </Button>
          </div>
        </section>
      </Show>
      <Show when={ligands().length === 0 && sides().length < 2}>
        <p>
          There is no ligand here, and no second chain. Select two parts to see where they touch.
        </p>
      </Show>
    </>
  );
}
