import { createMemo, createSignal, Show } from 'solid-js';
import { freeName } from '../../commands/names';
import type { AlignMethod, ComparisonSummary } from '../../engine';
import { type Fittable, fittableIn, fittingOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { colorBy } from '../ColorChoices';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { Profile } from './Profile';
import { ScopeSelect } from './ScopeSelect';
import { Term } from '../learn/Term';

const METHODS = [
  { value: 'sequence', label: 'Sequence' },
  { value: 'structure', label: 'Shape' },
] as const satisfies readonly { value: AlignMethod; label: string }[];

/** Lay one structure over another, and see where they differ (E11-S3, E11-S5). */
export function Compare() {
  return (
    <>
      <Align />
      <Compared />
    </>
  );
}

function Align() {
  const app = useApp();
  const [method, setMethod] = createSignal<AlignMethod>('sequence');
  const [working, setWorking] = createSignal(false);
  const all = createMemo(() => fittableIn(app.objects()));
  const fitting = createMemo(() => fittingOf(all(), app.fitting()));
  /** An object moves as a whole, so a chain of it needs to be one of its own. */
  const isWithinOne = () => fitting()?.mobile.object === fitting()?.target.object;
  const isSame = () => fitting()?.mobile.selection === fitting()?.target.selection;

  const copyOf = async ({ object, chain, selection }: Fittable): Promise<string | null> => {
    const taken = [...app.objects(), ...app.selections()].map(({ name }) => name);
    const name = freeName(`${object}_${chain ?? 'copy'}`.replace(/[^\p{L}\p{N}_]+/gu, '_'), taken);
    const args = { name, selection };
    return (await app.do({ name: 'create', args })) ? name : null;
  };
  /** The same molecule in two shapes, as one that goes from the first to the second. */
  const morph = async () => {
    const chosen = fitting();
    if (!chosen) return;
    setWorking(true);
    try {
      const taken = [...app.objects(), ...app.selections()].map(({ name }) => name);
      const args = {
        name: freeName('movement', taken),
        start: chosen.mobile.object,
        end: chosen.target.object,
      };
      await app.doInOurs({ name: 'morph', args });
    } finally {
      setWorking(false);
    }
  };
  const align = async () => {
    const chosen = fitting();
    if (!chosen) return;
    setWorking(true);
    try {
      const { mobile, target } = chosen;
      const moving = isWithinOne() ? await copyOf(mobile) : mobile.selection;
      if (moving === null) return;
      const args = { mobile: moving, target: target.selection };
      const name = method() === 'sequence' ? 'align' : 'super';
      if (!(await app.do({ name, args }))) return;
      app.setFitting(args);
      await app.do({ name: 'zoom', args: { selection: `(${moving}) or (${target.selection})` } });
    } finally {
      setWorking(false);
    }
  };

  return (
    <Show
      when={fitting()}
      fallback={
        <p>
          Comparing takes two chains of protein or nucleic acid. Open another structure, and it can
          be laid over this one.
        </p>
      }
    >
      {(chosen) => (
        <>
          <label class="scope scope-named">
            <span>Move</span>
            <ScopeSelect
              label="What moves"
              scopes={all()}
              value={chosen().mobile.selection}
              onChange={(mobile) => app.setFitting({ mobile, target: chosen().target.selection })}
            />
          </label>
          <label class="scope scope-named">
            <span>Onto</span>
            <ScopeSelect
              label="What stays"
              scopes={all()}
              value={chosen().target.selection}
              onChange={(target) => app.setFitting({ target, mobile: chosen().mobile.selection })}
            />
          </label>
          <SegmentedControl
            label="Pair residues by"
            options={METHODS}
            value={method()}
            onChange={setMethod}
          />
          <p class="note">
            {method() === 'sequence'
              ? 'Pairs residues by their sequence, for the same protein or relatives of it.'
              : 'Pairs residues by where the backbone runs, for proteins whose sequences differ.'}
          </p>
          <div class="analysis-actions">
            <Button primary disabled={working() || isSame()} onClick={() => void align()}>
              {isWithinOne() ? 'Copy and align' : 'Align'}
            </Button>
            <Show when={!isWithinOne() && method() === 'sequence'}>
              <Button disabled={working()} onClick={() => void morph()}>
                Move between them
              </Button>
            </Show>
            <Show when={isWithinOne()}>
              <span>
                {isSame()
                  ? 'Choose two different ones.'
                  : 'Both are in one object, so what moves is copied first.'}
              </span>
            </Show>
          </div>
        </>
      )}
    </Show>
  );
}

/** What the last alignment found. */
function Compared() {
  const app = useApp();
  const pair = () => app.comparison();
  const share = () => {
    const pairs = pair()?.pairs ?? [];
    return Math.round((100 * pairs.filter(({ identical }) => identical).length) / pairs.length);
  };
  const values = createMemo(() =>
    (pair()?.pairs ?? []).flatMap(({ target, distance }) =>
      distance === null ? [] : [{ residue: target, value: distance }],
    ),
  );
  return (
    <Show when={pair()}>
      {(found) => (
        <section class="analysis-part" aria-label="Alignment">
          <header>
            <h3>{`${found().mobile} on ${found().target}`}</h3>
          </header>
          <dl class="figures">
            <div>
              <dt>
                <Term name="rmsd">RMSD</Term>
              </dt>
              <dd>{`${found().result.rmsd.toFixed(2)} Å`}</dd>
            </div>
            <div>
              <dt>Atoms aligned</dt>
              <dd>{found().result.atoms.toLocaleString('en-US')}</dd>
            </div>
            <div>
              <dt>Identical</dt>
              <dd>{`${share()}%`}</dd>
            </div>
            <Show when={found().result.score !== undefined}>
              <div>
                <dt>TM-score</dt>
                <dd>{found().result.score!.toFixed(2)}</dd>
              </div>
            </Show>
          </dl>
          <p class="note">{about(found())}</p>
          <div class="analysis-actions">
            <Button
              onClick={() =>
                void app.do(colorBy('deviation', `${found().mobile} or ${found().target}`))
              }
            >
              Colour by distance
            </Button>
            <Show when={app.view()?.sequence === false}>
              <Button
                onClick={() =>
                  void app.do({ name: 'set', args: { name: 'seq_view', value: 'on' } })
                }
              >
                Show the sequences
              </Button>
            </Show>
          </div>
          <Show when={values().length > 0}>
            <Profile
              label="Distance between partners, along the sequence"
              name="alignment"
              table={{ table: 'alignment', selection: '' }}
              values={values()}
              format={(value) => `${value.toFixed(2)} Å apart`}
            />
            <p class="note">
              {`How far the Cα atoms of partners are from each other now, in ångströms. The numbers are those of ${found().target}.`}
            </p>
          </Show>
        </section>
      )}
    </Show>
  );
}

function about({ by, result }: ComparisonSummary): string {
  if (by === 'structure') return 'A TM-score above 0.5 means that the fold is the same.';
  if (result.rejected === 0) return 'Every pair of atoms counts for the fit and the RMSD.';
  return `${count(result.rejected, 'more pair')} of atoms lie too far apart, and don’t count for the fit or the RMSD.`;
}
