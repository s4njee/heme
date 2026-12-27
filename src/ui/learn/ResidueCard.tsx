import { createMemo, createSignal, For, Show } from 'solid-js';
import { describeResidue, titled } from '../../analysis/names';
import type { ComponentFacts, Mutation, ResidueFacts } from '../../engine';
import { INTERACTION_NAMES } from '../../engine/interactions';
import { aminoAcid, aminoAcidsByGroup, GROUP_NAMES } from '../../learn/amino-acids';
import { selectionOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { CLICKED } from '../../state/picking';
import { count } from '../../util/text';
import { createAnswer } from '../analysis/asked';
import { Button } from '../primitives/Button';
import { Sketch } from './Sketch';
import { Term } from './Term';

const SECONDARY: Readonly<Record<string, string>> = {
  H: 'In a helix',
  S: 'In a strand',
  L: 'In a loop',
};

const MOLECULES: Readonly<Record<ResidueFacts['molecule'], string>> = {
  protein: 'Amino acid',
  dna: 'DNA nucleotide',
  rna: 'RNA nucleotide',
  carbohydrate: 'Sugar',
  ligand: 'Ligand',
  ion: 'Ion',
  water: 'Water',
};

/** A residue or a ligand, with everything the file and the chemistry say about it (E13-S3, S11). */
export function ResidueCard(props: { item: string }) {
  const app = useApp();
  /** What was asked for, or what was clicked last. */
  const about = () => props.item || (clicked() ? CLICKED : '');
  const clicked = () => app.selections().some(({ name, atoms }) => name === CLICKED && atoms > 0);
  const found = createAnswer(app, about, (engine, selection) => engine.residueFacts(selection), {
    selections: true,
  });
  return (
    <Show
      when={found().value}
      fallback={
        <p>
          {found().problem ||
            (about()
              ? 'Looking…'
              : 'Click a residue or a ligand in the 3D view, or in the sequence, to read about it.')}
        </p>
      }
    >
      {(facts) => <Card facts={facts()} />}
    </Show>
  );
}

function Card(props: { facts: ResidueFacts }) {
  const app = useApp();
  const known = () => aminoAcid(props.facts.parent || props.facts.residueName);
  const component = () => props.facts.component;
  const isProtein = () => props.facts.molecule === 'protein';
  return (
    <>
      <section class="learn-part" aria-label="Residue">
        <header class="learn-card-head">
          <h3>{component().name || titled(props.facts.residueName)}</h3>
          <Button onClick={() => void app.run(`zoom ${props.facts.selection}, 5`)}>
            Zoom to it
          </Button>
        </header>
        <p class="learn-codes">
          <span>{props.facts.residueName}</span>
          <Show when={props.facts.code}>
            <span>{props.facts.code}</span>
          </Show>
          <span>{describeResidue(props.facts)}</span>
        </p>
        <Show when={props.facts.parent}>
          {(parent) => (
            <p>
              {`A modified ${aminoAcid(parent())?.name.toLowerCase() ?? parent()}: the file calls it ${props.facts.residueName}.`}{' '}
              <Term name="heteroatom" />
            </p>
          )}
        </Show>
        <Show when={known()}>
          {(acid) => (
            <>
              <Sketch
                drawing={acid().drawing}
                label={`Structure of ${acid().name}`}
                width={300}
                height={170}
              />
              <p>{acid().note}</p>
              <dl class="figures">
                <div>
                  <dt>Class</dt>
                  <dd>{GROUP_NAMES[acid().group]}</dd>
                </div>
                <div>
                  <dt>Weight</dt>
                  <dd>{`${acid().weight.toFixed(1)} Da`}</dd>
                </div>
                <Show when={acid().pKa}>
                  {(pKa) => (
                    <div>
                      <dt>Side-chain pKa</dt>
                      <dd>{pKa().toFixed(2)}</dd>
                    </div>
                  )}
                </Show>
                <div>
                  <dt>Hydropathy</dt>
                  <dd>{acid().hydropathy.toFixed(1)}</dd>
                </div>
              </dl>
            </>
          )}
        </Show>
        <dl class="figures">
          <div>
            <dt>Kind</dt>
            <dd>{MOLECULES[props.facts.molecule]}</dd>
          </div>
          <Show when={SECONDARY[props.facts.secondary]}>
            {(where) => (
              <div>
                <dt>
                  <Term name="secondary-structure">Secondary</Term>
                </dt>
                <dd>{where()}</dd>
              </div>
            )}
          </Show>
          <Show when={props.facts.phi !== null && props.facts.psi !== null}>
            <div>
              <dt>
                <Term name="phi-psi">φ, ψ</Term>
              </dt>
              <dd>{`${props.facts.phi!.toFixed(0)}°, ${props.facts.psi!.toFixed(0)}°`}</dd>
            </div>
          </Show>
          <div>
            <dt>
              <Term name="b-factor">B-factor</Term>
            </dt>
            <dd>{props.facts.b.toFixed(1)}</dd>
          </div>
          <Show when={props.facts.occupancy < 1}>
            <div>
              <dt>
                <Term name="occupancy">Occupancy</Term>
              </dt>
              <dd>{props.facts.occupancy.toFixed(2)}</dd>
            </div>
          </Show>
          <div>
            <dt>Atoms</dt>
            <dd>{String(props.facts.atoms)}</dd>
          </div>
        </dl>
        <Show when={props.facts.alternates.length > 0}>
          <p>
            {`Its atoms are modelled in ${count(props.facts.alternates.length, 'place')}: ${props.facts.alternates.join(', ')}.`}{' '}
            <Term name="alternate-location" />
          </p>
        </Show>
        <Show when={props.facts.bridge}>
          {(bridge) => (
            <p>
              {`Its sulfur is bonded to ${describeResidue(bridge())}: a disulfide bond.`}{' '}
              <button
                type="button"
                class="link"
                onClick={() => void app.run(`zoom ${selectionOf(bridge())}, 5`)}
              >
                Show it
              </button>
            </p>
          )}
        </Show>
        <Show when={props.facts.sites.length > 0}>
          <>
            <h4>What the depositors say it does</h4>
            <ul class="learn-sites">
              <For each={props.facts.sites}>{(site) => <li>{site}</li>}</For>
            </ul>
          </>
        </Show>
        <Show when={props.facts.links.length > 0}>
          <>
            <h4>Bonded to</h4>
            <div class="choices">
              <For each={props.facts.links}>
                {(link) => (
                  <button type="button" onClick={() => app.learn('residue', selectionOf(link))}>
                    {describeResidue(link)}
                  </button>
                )}
              </For>
            </div>
          </>
        </Show>
      </section>

      <Show when={!isProtein() || props.facts.parent}>
        <LigandPart component={component()} />
      </Show>
      <Show when={isProtein() && !props.facts.parent}>
        <MutatePart facts={props.facts} />
      </Show>
    </>
  );
}

/** The chemistry of a ligand, and where to read more about it (E13-S11). */
function LigandPart(props: { component: ComponentFacts }) {
  const one = () => props.component;
  return (
    <section class="learn-part" aria-label="Chemistry">
      <h3>Chemistry</h3>
      <Show when={one().drawing}>
        {(drawing) => (
          <Sketch
            drawing={drawing()}
            label={`Flat drawing of ${one().name || one().id}`}
            width={300}
            height={200}
          />
        )}
      </Show>
      <dl class="figures">
        <div>
          <dt>Component</dt>
          <dd>{one().id}</dd>
        </div>
        <Show when={one().formula}>
          <div>
            <dt>Formula</dt>
            <dd>{one().formula}</dd>
          </div>
        </Show>
        <Show when={one().weight > 0}>
          <div>
            <dt>Weight</dt>
            <dd>{`${one().weight.toFixed(2)} Da`}</dd>
          </div>
        </Show>
        <Show when={one().copies > 1}>
          <div>
            <dt>Copies here</dt>
            <dd>{String(one().copies)}</dd>
          </div>
        </Show>
      </dl>
      <Show when={one().synonyms}>{(synonyms) => <p>{`Also called ${synonyms()}.`}</p>}</Show>
      <ul class="learn-links">
        <li>
          <a
            href={`https://www.rcsb.org/ligand/${one().id}`}
            target="_blank"
            rel="noreferrer noopener"
          >
            {`Ligand ${one().id} at RCSB`}
          </a>
        </li>
        <Show when={one().inchiKey}>
          {(key) => (
            <li>
              <a
                href={`https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(key())}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                At PubChem
              </a>
            </li>
          )}
        </Show>
        <Show when={one().kind === 'ligand' && one().name}>
          {(name) => (
            <li>
              <a
                href={`https://go.drugbank.com/unearth/q?searcher=drugs&query=${encodeURIComponent(name())}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                Look for it at DrugBank
              </a>
            </li>
          )}
        </Show>
      </ul>
    </section>
  );
}

/** Make this residue into another amino acid and see what it runs into (E13-S10). */
function MutatePart(props: { facts: ResidueFacts }) {
  const app = useApp();
  const [to, setTo] = createSignal('TRP');
  const [shape, setShape] = createSignal('');
  const [problem, setProblem] = createSignal('');
  /**
   * What the last change did, as long as this residue is still what it was made into: undo puts
   * the old one back. The engine knows it once the command is done, which is when the steps to
   * undo change.
   */
  const made = createMemo<Mutation | null>(() => {
    app.steps();
    const { selection, residueName } = props.facts;
    const last = app.ask((engine) => engine.mutation()) ?? null;
    return last?.selection === selection && last.to === residueName ? last : null;
  });
  const rotamers = createMemo(() => {
    const component = to();
    return app.ask((engine) => engine.rotamers(component)) ?? [];
  });
  const chosen = () => {
    const all = rotamers();
    return all.some(({ name }) => name === shape()) ? shape() : (all[0]?.name ?? '');
  };
  const changes = () => {
    const one = made();
    if (!one) return [];
    return [
      ...one.lost.map((link) => ({ gone: true, link })),
      ...one.gained.map((link) => ({ gone: false, link })),
    ];
  };
  async function apply() {
    setProblem('');
    const name = chosen();
    const worked = await app.do({
      name: 'mutate',
      args: {
        selection: props.facts.selection,
        residue: to(),
        ...(name ? { rotamer: name } : {}),
      },
    });
    if (!worked) {
      setProblem('That didn’t work — the log says why.');
    }
  }
  return (
    <section class="learn-part" aria-label="Make it another amino acid">
      <h3>Make it another amino acid</h3>
      <p>
        Heme keeps the backbone, puts the new side chain on it in the shape you pick, and says what
        it runs into. It is a model of the geometry — not a prediction of whether the protein would
        still fold or hold together.
      </p>
      <label class="learn-field">
        <span>Into</span>
        <select
          aria-label="Amino acid"
          value={to()}
          onChange={(event) => {
            setTo(event.currentTarget.value);
            setShape('');
          }}
        >
          <For each={aminoAcidsByGroup()}>
            {(group) => (
              <optgroup label={GROUP_NAMES[group.group]}>
                <For each={group.members}>
                  {(acid) => (
                    <option value={acid.component} selected={acid.component === to()}>
                      {`${acid.name} (${acid.component})`}
                    </option>
                  )}
                </For>
              </optgroup>
            )}
          </For>
        </select>
      </label>
      <Show when={rotamers().length > 0}>
        <label class="learn-field">
          <span>
            <Term name="rotamer">Rotamer</Term>
          </span>
          <select
            aria-label="Rotamer"
            value={chosen()}
            onChange={(event) => setShape(event.currentTarget.value)}
          >
            <For each={rotamers()}>
              {(one) => (
                <option value={one.name} selected={one.name === chosen()}>
                  {`${one.name} — ${(one.frequency * 100).toFixed(0)}% · χ ${one.chis.map((chi) => `${chi}°`).join(', ')}`}
                </option>
              )}
            </For>
          </select>
        </label>
      </Show>
      <Button primary onClick={() => void apply()}>
        {`Make it ${(aminoAcid(to())?.name ?? to()).toLowerCase()}`}
      </Button>
      <Show when={problem()}>{(text) => <p class="learn-problem">{text()}</p>}</Show>
      <Show when={made()}>
        {(one) => (
          <>
            <h4>{`${one().clashes.length === 0 ? 'Nothing it runs into' : count(one().clashes.length, 'clash')}`}</h4>
            <Show when={one().clashes.length > 0}>
              <ul class="learn-clashes">
                <For each={one().clashes}>
                  {(clash) => (
                    <li>
                      {`${clash.atom} into ${clash.otherAtom} of ${describeResidue(clash.with)}: ${clash.distance.toFixed(2)} Å apart, ${clash.overlap.toFixed(2)} Å too close`}
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={changes().length > 0}>
              <>
                <h4>Interactions</h4>
                <ul class="learn-clashes">
                  <For each={changes()}>
                    {({ gone, link }) => (
                      <li>
                        {`${gone ? 'Lost' : 'Gained'}: ${INTERACTION_NAMES[link.kind].toLowerCase()} with ${describeResidue(link.to)}, ${link.distance.toFixed(2)} Å`}
                      </li>
                    )}
                  </For>
                </ul>
              </>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
