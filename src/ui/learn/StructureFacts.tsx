import { createMemo, For, Show } from 'solid-js';
import type { EntitySummary, EntryFacts } from '../../engine';
import { qualityNotes } from '../../learn/quality';
import { suggestionsFor } from '../../learn/suggestions';
import { selectionOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { count } from '../../util/text';
import { Button } from '../primitives/Button';
import { ask } from '../analysis/asked';
import { Term } from './Term';

const KINDS: Readonly<Record<EntitySummary['kind'], string>> = {
  protein: 'Protein',
  dna: 'DNA',
  rna: 'RNA',
  carbohydrate: 'Carbohydrate',
  ligand: 'Ligand',
  ion: 'Ion',
  water: 'Water',
};

const date = (iso: string) => {
  const when = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(when.getTime())
    ? iso
    : when.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        // Without this, it is the day before anywhere west of Greenwich.
        timeZone: 'UTC',
      });
};

const POLYMERS: readonly EntitySummary['kind'][] = ['protein', 'dna', 'rna', 'carbohydrate'];

/** The line under an entity's name: where it is, how much of it, and what it is made of. */
function detailOf(entity: EntitySummary): string {
  if (entity.kind === 'water') return count(entity.copies, 'molecule');
  const parts = [
    entity.chains.length > 0 ? `chain ${entity.chains.join(', ')}` : '',
    entity.copies > 1 ? `${entity.copies} copies` : '',
    POLYMERS.includes(entity.kind) && entity.residues > 0
      ? `${count(entity.residues, 'residue')} each`
      : '',
    entity.weight > 0 ? weight(entity.weight) : '',
    entity.formula,
  ];
  return parts.filter(Boolean).join(' · ');
}

const weight = (daltons: number) =>
  daltons >= 1000 ? `${(daltons / 1000).toFixed(1)} kDa` : `${Math.round(daltons)} Da`;

/** What the file says about the entry, in words a student can use (E13-S1, S2, S12). */
export function StructureFacts(props: { object: string }) {
  const app = useApp();
  const facts = createMemo(() => ask(app, (engine) => engine.entry(props.object)));
  return (
    <Show when={facts().value} fallback={<p>{facts().problem || 'Open a structure first.'}</p>}>
      {(found) => <Facts facts={found()} />}
    </Show>
  );
}

function Facts(props: { facts: EntryFacts }) {
  const app = useApp();
  const notes = createMemo(() => qualityNotes(props.facts));
  const object = () => app.objects().find(({ name }) => name === props.facts.object);
  const suggestions = createMemo(() => {
    const one = object();
    if (!one) return [];
    const { residues } = ask(app, (engine) => ({ residues: engine.residues(one.name) })).value ?? {
      residues: [],
    };
    return suggestionsFor(props.facts, one, (component) => {
      const copy = residues.find(({ residueName }) => residueName === component);
      return copy ? selectionOf(copy) : `${one.name} and resn ${component}`;
    });
  });
  const citation = () => props.facts.citation;
  const authors = () => {
    const all = citation()?.authors ?? [];
    return all.length > 3 ? `${all.slice(0, 3).join(', ')} et al.` : all.join(', ');
  };
  return (
    <>
      <section class="learn-part" aria-label="About this structure">
        <h3>{props.facts.title || props.facts.object}</h3>
        <Show when={props.facts.keywords}>
          <p class="learn-keywords">{props.facts.keywords}</p>
        </Show>
        <dl class="figures">
          <Show when={props.facts.pdb}>
            <div>
              <dt>Entry</dt>
              <dd>{props.facts.pdb}</dd>
            </div>
          </Show>
          <Show when={props.facts.experiment}>
            {(experiment) => (
              <>
                <div>
                  <dt>Method</dt>
                  <dd>{experiment().method}</dd>
                </div>
                <Show when={experiment().resolution}>
                  {(resolution) => (
                    <div>
                      <dt>
                        <Term name="resolution">Resolution</Term>
                      </dt>
                      <dd>{`${resolution().toFixed(2)} Å`}</dd>
                    </div>
                  )}
                </Show>
              </>
            )}
          </Show>
          <Show when={props.facts.rWork}>
            {(rWork) => (
              <div>
                <dt>R-work</dt>
                <dd>{rWork().toFixed(3)}</dd>
              </div>
            )}
          </Show>
          <Show when={props.facts.rFree}>
            {(rFree) => (
              <div>
                <dt>
                  <Term name="r-free">R-free</Term>
                </dt>
                <dd>{rFree().toFixed(3)}</dd>
              </div>
            )}
          </Show>
          <Show when={props.facts.confidence}>
            {(confidence) => (
              <div>
                <dt>
                  <Term name="plddt">Mean pLDDT</Term>
                </dt>
                <dd>{confidence().mean.toFixed(1)}</dd>
              </div>
            )}
          </Show>
          <Show when={props.facts.states > 1}>
            <div>
              <dt>States</dt>
              <dd>{String(props.facts.states)}</dd>
            </div>
          </Show>
          <Show when={props.facts.deposited}>
            <div>
              <dt>Deposited</dt>
              <dd>{date(props.facts.deposited)}</dd>
            </div>
          </Show>
          <Show when={props.facts.released && props.facts.released !== props.facts.deposited}>
            <div>
              <dt>Released</dt>
              <dd>{date(props.facts.released)}</dd>
            </div>
          </Show>
        </dl>
        <Show when={props.facts.organisms.length > 0}>
          <p>
            From <em>{props.facts.organisms.join(', ')}</em>.
          </p>
        </Show>
        <Show when={citation()}>
          {(one) => (
            <p class="learn-citation">
              {authors()}
              {one().title ? ` ${one().title.replace(/\.?$/, '.')}` : ''}
              {one().journal ? ` ${one().journal}` : ''}
              {one().volume ? ` ${one().volume}` : ''}
              {one().pages ? `, ${one().pages}` : ''}
              {one().year ? ` (${one().year})` : ''}
              <Show when={one().doi}>
                {(doi) => (
                  <>
                    {' '}
                    <a href={`https://doi.org/${doi()}`} target="_blank" rel="noreferrer noopener">
                      doi:{doi()}
                    </a>
                  </>
                )}
              </Show>
            </p>
          )}
        </Show>
        <Show when={props.facts.pdb}>
          <p>
            <a
              href={`https://www.rcsb.org/structure/${props.facts.pdb}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              {`Entry ${props.facts.pdb} at RCSB`}
            </a>
          </p>
        </Show>
      </section>

      <section class="learn-part" aria-label="What is in it">
        <h3>What is in it</h3>
        <ul class="learn-entities">
          <For each={props.facts.entities}>
            {(entity) => (
              <li>
                <button
                  type="button"
                  onClick={() =>
                    void app.run(`select entity, ${props.facts.object} and ${entity.selection}`)
                  }
                >
                  <span class="learn-entity-kind">{KINDS[entity.kind]}</span>
                  <span class="learn-entity-name">
                    {entity.description || entity.chemicalName || entity.component || 'Unnamed'}
                  </span>
                  <span class="learn-entity-detail">{detailOf(entity)}</span>
                </button>
                <Show when={entity.uniprot.length > 0}>
                  <span class="learn-entity-links">
                    <For each={entity.uniprot}>
                      {(accession) => (
                        <a
                          href={`https://www.uniprot.org/uniprotkb/${accession}`}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          {accession}
                        </a>
                      )}
                    </For>
                  </span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section class="learn-part" aria-label="What to trust">
        <h3>What you can trust here</h3>
        <ul class="learn-notes">
          <For each={notes()}>
            {(note) => (
              <li class={`learn-note learn-note-${note.kind}`}>
                <h4>{note.title}</h4>
                <p>
                  {note.text}
                  <Show when={note.term}>
                    {(name) => (
                      <>
                        {' '}
                        <Term name={name()} />
                      </>
                    )}
                  </Show>
                </p>
              </li>
            )}
          </For>
        </ul>
      </section>

      <Show when={suggestions().length > 0}>
        <section class="learn-part" aria-label="What to do next">
          <h3>What can I do next?</h3>
          <ul class="learn-next">
            <For each={suggestions()}>
              {(one) => (
                <li>
                  <Button onClick={() => void app.run(one.command)}>{one.title}</Button>
                  <p>{one.text}</p>
                  <code>{one.command}</code>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    </>
  );
}
