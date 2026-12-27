import type { EntryFacts } from '../engine';
import { count } from '../util/text';

/**
 * What a structure's numbers mean for what you can trust in it, in plain words (E13-S2). Nothing
 * here is a verdict on the structure: it says which parts of the model the data pinned down.
 */
export interface QualityNote {
  /** `trust` is reassuring, `care` is a warning, `fact` is neither. */
  readonly kind: 'trust' | 'care' | 'fact';
  readonly title: string;
  readonly text: string;
  /** A glossary term to read next. */
  readonly term?: string;
}

const one = (resolution: number): string => `${resolution.toFixed(2).replace(/0$/, '')} Å`;

export function qualityNotes(facts: EntryFacts): readonly QualityNote[] {
  const notes: QualityNote[] = [];
  const method = facts.experiment?.method ?? '';
  const resolution = facts.experiment?.resolution ?? null;

  if (facts.predicted) {
    notes.push(...predictedNotes(facts));
  } else if (resolution !== null) {
    notes.push(resolutionNote(resolution, /electron/i.test(method)));
  } else if (/nmr/i.test(method)) {
    notes.push({
      kind: 'fact',
      title: 'Measured in solution, not in a crystal',
      text: `NMR gives distances and angles rather than a picture, and every model in the file fits them. ${
        facts.states > 1
          ? `This entry holds ${facts.states} of them: where they agree the structure is well determined, and where they fan out it is not.`
          : 'Where several models disagree, the structure there is not well determined.'
      }`,
      term: 'nmr-ensemble',
    });
  }

  if (!facts.predicted && facts.rFree !== null && facts.rWork !== null) {
    const gap = facts.rFree - facts.rWork;
    notes.push({
      kind: gap > 0.07 ? 'care' : 'trust',
      title: `R-work ${facts.rWork.toFixed(3)}, R-free ${facts.rFree.toFixed(3)}`,
      text:
        gap > 0.07
          ? 'R-free is measured against data that was never used for fitting. A gap this wide between the two suggests the model has more detail in it than the data can support.'
          : 'R-free is measured against data that was never used for fitting. These two are close, which is what a well-behaved model looks like.',
      term: 'r-free',
    });
  } else if (!facts.predicted && facts.rWork !== null) {
    notes.push({
      kind: 'fact',
      title: `R-work ${facts.rWork.toFixed(3)}, and no R-free`,
      text: 'Entries refined before the early 1990s have no R-free, so there is no independent check of the fit in the file itself.',
      term: 'r-free',
    });
  }

  if (facts.missing > 0) {
    const where = facts.missingChains
      .map(({ chain, residues }) => `${residues} in chain ${chain}`)
      .join(', ');
    notes.push({
      kind: 'care',
      title: `Missing: ${count(facts.missing, 'residue')} of the sequence`,
      text: `The experiment couldn’t see ${where}. Those residues exist in the protein — usually in loops or at the ends that move too much to be seen. The sequence strip shows them as gaps, and the chain will look broken there.`,
    });
  }

  if (facts.alternateResidues > 0) {
    notes.push({
      kind: 'fact',
      title: `${count(facts.alternateResidues, 'residue')} in more than one position`,
      text: 'The data showed these residues sitting two ways at once across the copies in the crystal, so both are in the file. Heme measures from the first.',
      term: 'alternate-location',
    });
  }

  if (!facts.hydrogens && !facts.predicted && resolution !== null && resolution > 1.2) {
    notes.push({
      kind: 'fact',
      title: 'No hydrogens',
      text: 'X-rays are scattered by electrons, and a hydrogen has only one, so hydrogens are almost never in a crystal structure. Hydrogen bonds here are worked out from where the heavy atoms are. Use h_add to put hydrogens in by geometry.',
      term: 'hydrogen-bond',
    });
  }

  if (facts.assemblies.length > 0) {
    const first = facts.assemblies[0]!;
    notes.push({
      kind: 'fact',
      title: 'What the file lists isn’t the working molecule',
      text: `The coordinates are the asymmetric unit of the crystal. The depositors say the molecule in a cell is ${first.form || 'a larger assembly'}, which Heme can build with “set assembly, ${first.id}”.`,
      term: 'biological-assembly',
    });
  }

  return notes;
}

function resolutionNote(resolution: number, cryoEm: boolean): QualityNote {
  const at = `At ${one(resolution)}`;
  if (resolution <= 1.2) {
    return {
      kind: 'trust',
      title: `${at}, you can see single atoms`,
      text: 'Individual atoms are resolved, and some hydrogens show. Bond lengths, side-chain positions and waters can all be taken at face value.',
      term: 'resolution',
    };
  }
  if (resolution <= 1.8) {
    return {
      kind: 'trust',
      title: `${at}, side chains and waters are clear`,
      text: 'Side chains are placed by what was seen, ordered waters are real, and alternate positions can be told apart. This is as good as most structures get.',
      term: 'resolution',
    };
  }
  if (resolution <= 2.5) {
    return {
      kind: 'trust',
      title: `${at}, the backbone is sure and most side chains are good`,
      text: 'The fold and the backbone are reliable, and so are side chains in the core. Long side chains on the surface — lysine, glutamate, arginine — are often modelled in their most likely shape rather than a seen one.',
      term: 'resolution',
    };
  }
  if (resolution <= 3.5) {
    return {
      kind: 'care',
      title: `${at}, side-chain positions are approximate`,
      text: `${cryoEm ? 'The map' : 'The density'} shows the chain and the shape of large groups, but not where each side chain points. Trust the fold, the position of ligands and the contacts between chains; don’t measure a hydrogen bond here and call it exact.`,
      term: 'resolution',
    };
  }
  return {
    kind: 'care',
    title: `${at}, only the overall shape is determined`,
    text: 'At this resolution the chain can be traced and domains placed, but individual residues are not resolved. Read it as an architecture, not as a set of coordinates.',
    term: 'resolution',
  };
}

function predictedNotes(facts: EntryFacts): QualityNote[] {
  const share = (value: number) => `${Math.round(value * 100)}%`;
  const confidence = facts.confidence;
  const notes: QualityNote[] = [
    {
      kind: 'care',
      title: 'This is a prediction, not a measurement',
      text: 'No experiment was done. A program worked out the most likely shape from the sequence and from everything known about related proteins. It is usually close for a well-studied family, and it cannot tell you about shapes a protein takes only when it binds something.',
      term: 'plddt',
    },
  ];
  if (!confidence) return notes;
  notes.push({
    kind: confidence.mean > 80 ? 'trust' : 'care',
    title: `Mean confidence ${confidence.mean.toFixed(0)} out of 100`,
    text: `${share(confidence.veryHigh)} of residues are above 90, where even side chains can be trusted, and ${share(confidence.confident)} are between 70 and 90, where the backbone is good. ${share(confidence.low + confidence.veryLow)} are below 70${
      confidence.veryLow > 0.1
        ? `, and ${share(confidence.veryLow)} are below 50 — those stretches often have no fixed shape at all until the protein binds a partner.`
        : '.'
    }`,
    term: 'plddt',
  });
  notes.push({
    kind: 'fact',
    title: 'Where the parts sit is a separate question',
    text: 'Confidence is local. Two domains can each be predicted well while the angle between them is a guess, so be careful before measuring across a long distance.',
  });
  return notes;
}
