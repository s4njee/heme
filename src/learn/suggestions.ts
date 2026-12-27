import type { EntryFacts, ObjectSummary } from '../engine';
import { tourAbout } from './tours';

/** Something worth trying next, and the command that does it (E13-S12). */
export interface Suggestion {
  readonly title: string;
  /** Why it is worth doing, in a line. */
  readonly text: string;
  readonly command: string;
}

/**
 * What to try with this structure, from what is actually in it. `oneOf` selects the first copy of
 * a component, because a close-up shows only one.
 */
export function suggestionsFor(
  facts: EntryFacts,
  object: ObjectSummary,
  oneOf: (component: string) => string,
): readonly Suggestion[] {
  const out: Suggestion[] = [];
  const name = object.name;
  const ligands = facts.entities.filter(({ kind }) => kind === 'ligand');
  const ions = facts.entities.filter(({ kind }) => kind === 'ion');
  const polymers = object.parts.filter((chain) =>
    chain.parts.some(({ kind }) => kind === 'polymer'),
  );
  const protein = facts.entities.some(({ kind }) => kind === 'protein');
  const nucleic = facts.entities.some(({ kind }) => kind === 'dna' || kind === 'rna');

  const found = tourAbout(facts.pdb);
  if (found) {
    out.push({
      title: `Follow the tour: ${found.title}`,
      text: `${found.steps.length} scenes with something to read at each.`,
      command: `tour ${found.id}`,
    });
  }
  const first = ligands[0];
  if (first) {
    out.push({
      title: `See what holds ${first.component}`,
      text: `${first.chemicalName ? `${first.chemicalName}: ` : ''}the residues around it, a flat drawing, and the interactions between them.`,
      command: `focus ${oneOf(first.component)}`,
    });
  }
  const ion = ions[0];
  if (ion && !first) {
    out.push({
      title: `See what holds the ${ion.component} ion`,
      text: 'Metal ions are held by a few side chains in a fixed arrangement.',
      command: `focus ${oneOf(ion.component)}`,
    });
  }
  const [one, other] = polymers;
  if (one && other) {
    out.push({
      title: `Look at where chains ${one.id} and ${other.id} touch`,
      text: 'Lists the residues on both sides and how much surface they hide from water.',
      command: `interface ${name} and chain ${one.id} and polymer, ${name} and chain ${other.id} and polymer`,
    });
  }
  if (facts.states > 1) {
    out.push({
      title: `Play the ${facts.states} states`,
      text: 'Each is a model that fits the data. What moves between them is what the data left open.',
      command: `mplay ${name}`,
    });
  }
  if (protein) {
    out.push({
      title: 'Walk through the four levels of structure',
      text: 'From the sequence to the whole assembly, on this protein.',
      command: 'level primary',
    });
  }
  if (facts.predicted) {
    out.push({
      title: 'Colour it by how sure the prediction is',
      text: 'Blue is confident, orange is not; read the notes before trusting a loop.',
      command: `color by b_factor, ${name}`,
    });
  } else if (protein) {
    out.push({
      title: 'Colour it by how much each atom moves',
      text: 'High B-factors mark the parts the experiment pinned down least.',
      command: `color by b_factor, ${name}`,
    });
  }
  if (protein) {
    out.push({
      title: 'Look for disulfide bonds',
      text: 'Pairs of cysteines bonded through their sulfurs, which staple a fold together.',
      command: `disulfides ${name}`,
    });
  }
  if (nucleic) {
    out.push({
      title: 'See the base pairs',
      text: 'Hydrogen bonds between the two strands, two for A–T and three for G–C.',
      command: `interactions ${name} and polymer.nucleic, ${name} and polymer.nucleic, hbond`,
    });
  }
  if (facts.assemblies.length > 0 && facts.assemblies[0]!.id !== '') {
    out.push({
      title: 'Build the working molecule',
      text: 'The file holds part of a crystal; the assembly is what the protein is in life.',
      command: `set assembly, ${facts.assemblies[0]!.id}, ${name}`,
    });
  }
  if (protein) {
    out.push({
      title: 'Check the backbone angles',
      text: 'A Ramachandran plot shows which residues sit where few can.',
      command: `ramachandran ${name} and polymer`,
    });
  }
  return out;
}
