import { createMemo, createSignal, Show } from 'solid-js';
import { shortResidue } from '../../analysis/names';
import type { ResidueArea } from '../../engine';
import { selectResidues } from '../../state/analysis';
import { CLICKED } from '../../state/picking';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { ask, createAnswer } from './asked';
import { SaveButtons } from './Figure';
import { Profile } from './Profile';
import { ResidueTable } from './ResidueTable';
import { Term } from '../learn/Term';

/** How sure an experiment or a prediction is of each residue (E10-S10). */
export function BFactors(props: { selection: string }) {
  const app = useApp();
  const found = createMemo(() =>
    ask(app, (engine) =>
      engine
        .residues(props.selection)
        .filter(({ molecule }) => /^(protein|dna|rna)$/.test(molecule)),
    ),
  );
  const residues = () => found().value ?? [];
  const predicted = createMemo(() => {
    const models = new Set(app.objects().flatMap((one) => (one.predicted ? [one.name] : [])));
    return residues().length > 0 && residues().every(({ object }) => models.has(object));
  });
  const mean = () => residues().reduce((sum, { b }) => sum + b, 0) / residues().length;
  const name = () => (predicted() ? 'pLDDT' : 'B-factor');
  return (
    <Show
      when={residues().length > 0}
      fallback={<p>{found().problem || 'There is no protein or nucleic acid there.'}</p>}
    >
      <dl class="figures">
        <div>
          <dt>
            Mean <Term name={predicted() ? 'plddt' : 'b-factor'}>{name()}</Term>
          </dt>
          <dd>{`${mean().toFixed(1)}${predicted() ? '' : ' Å²'}`}</dd>
        </div>
      </dl>
      <Profile
        label={`${name()} along the sequence`}
        name={predicted() ? 'plddt' : 'b-factors'}
        table={{ table: 'b_factors', selection: props.selection }}
        values={residues().map((residue) => ({ residue, value: residue.b }))}
        most={predicted() ? 100 : undefined}
        format={(value) => (predicted() ? `pLDDT ${value.toFixed(0)}` : `${value.toFixed(1)} Å²`)}
        marks={predicted() ? [{ value: 70, label: 'Dashed: 70, the least to trust' }] : []}
      />
      <p class="note">
        {predicted()
          ? 'How sure the prediction is, out of 100. Parts below 50 often have no fixed shape at all.'
          : 'The mean over the atoms of each residue. High values are where atoms move, or where the experiment saw little.'}
      </p>
    </Show>
  );
}

/** What water can reach of each residue (E10-S7). */
export function Areas(props: { selection: string }) {
  const app = useApp();
  const found = createAnswer(
    app,
    () => props.selection,
    (engine, selection) => engine.areas(selection),
  );
  const areas = (): readonly ResidueArea[] | null => found().value;
  const [unit, setUnit] = createSignal<'relative' | 'area'>('relative');
  const total = () => (areas() ?? []).reduce((sum, { area }) => sum + area, 0);
  const known = createMemo(() => (areas() ?? []).filter(({ relative }) => relative !== null));
  const values = createMemo(() =>
    known().map((residue) => ({
      residue,
      value: unit() === 'relative' ? residue.relative! * 100 : residue.area,
    })),
  );
  return (
    <Show
      when={areas()?.length}
      fallback={
        <p>{found().problem || (areas() ? 'There is nothing to measure.' : 'Measuring…')}</p>
      }
    >
      <dl class="figures">
        <div>
          <dt>
            <Term name="sasa">Open to water</Term>
          </dt>
          <dd>{`${Math.round(total()).toLocaleString('en-US')} Å²`}</dd>
        </div>
        <div>
          <dt>Mostly buried</dt>
          <dd>
            {`${known().filter(({ relative }) => relative! < 0.2).length} of ${known().length}`}
          </dd>
        </div>
      </dl>
      <Show when={values().length > 0} fallback={<Listed areas={areas()!} />}>
        <SegmentedControl
          label="As"
          options={[
            { value: 'relative', label: 'Share of the residue' },
            { value: 'area', label: 'Area' },
          ]}
          value={unit()}
          onChange={setUnit}
        />
        <Profile
          label="Surface that water can reach, along the sequence"
          name="surface-area"
          table={{ table: 'areas', selection: props.selection }}
          values={values()}
          most={unit() === 'relative' ? 100 : undefined}
          format={(value) =>
            unit() === 'relative' ? `${value.toFixed(0)}% open` : `${value.toFixed(0)} Å²`
          }
          marks={unit() === 'relative' ? [{ value: 20, label: 'Dashed: 20%, mostly buried' }] : []}
        />
      </Show>
      <p class="note">
        For a ball of water rolling over the whole object. To see how much two chains hide from it,
        look at their interface.
      </p>
    </Show>
  );
}

/** Ligands and nucleotides have no most that they could be compared with. */
function Listed(props: { areas: readonly ResidueArea[] }) {
  return (
    <ResidueTable
      label="Surface that water can reach"
      columns={['Residue', 'Å²']}
      numbers={1}
      rows={props.areas.map((one) => ({
        key: `${one.object}/${one.copy}/${one.atom}`,
        residues: [one],
        cells: [shortResidue(one), one.area.toFixed(0)],
      }))}
    />
  );
}

/** Bonds between cysteines (E10-S6). */
export function Disulfides(props: { selection: string }) {
  const app = useApp();
  const found = createMemo(() => ask(app, (engine) => engine.disulfides(props.selection)));
  const bonds = () => found().value ?? [];
  const both = () => bonds().flatMap(({ from, to }) => [from, to]);
  return (
    <Show
      when={bonds().length > 0}
      fallback={<p>{found().problem || 'There are no disulfide bonds here.'}</p>}
    >
      <div class="analysis-actions">
        <Button
          onClick={() => {
            void app.do(selectResidues(both()));
            const args = { representation: 'sticks', selection: CLICKED };
            void app.do({ name: 'show', args });
          }}
        >
          Show all as sticks
        </Button>
        <span>{count(bonds().length, 'bond')}</span>
      </div>
      <ResidueTable
        label="Disulfide bonds"
        columns={['Between', 'And', 'S–S', 'χ₃']}
        numbers={2}
        rows={bonds().map(({ from, to, distance, dihedral }) => ({
          key: `${from.object}/${from.copy}/${from.atom}/${to.atom}`,
          residues: [from, to],
          cells: [
            shortResidue(from),
            shortResidue(to),
            `${distance.toFixed(2)} Å`,
            `${dihedral.toFixed(0).replace('-', '−')}°`,
          ],
        }))}
      />
      <p class="note">
        χ₃ is the twist around the bond. It is near 90° or −90° when nothing strains it.
      </p>
      <SaveButtons name="disulfides" table={{ table: 'disulfides', selection: props.selection }} />
    </Show>
  );
}
