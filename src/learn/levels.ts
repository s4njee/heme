import type { EntryFacts, ObjectSummary } from '../engine';
import { count } from '../util/text';

/**
 * The four levels of protein structure, each shown on the protein that is loaded (E13-S5). The
 * commands are ordinary Heme commands, so the level control and the `level` command agree, and
 * the log shows what changed.
 */
export const LEVELS = ['primary', 'secondary', 'tertiary', 'quaternary'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_NAMES: Readonly<Record<Level, string>> = {
  primary: 'Primary',
  secondary: 'Secondary',
  tertiary: 'Tertiary',
  quaternary: 'Quaternary',
};

export const LEVEL_ABOUT: Readonly<Record<Level, string>> = {
  primary: 'The order of the residues',
  secondary: 'Helices and strands',
  tertiary: 'How one chain folds',
  quaternary: 'How the chains come together',
};

/** What to run for a level. `object` is the name of the object it is shown on. */
export function levelCommands(level: Level, object: string, facts?: EntryFacts | null): string[] {
  const o = object;
  switch (level) {
    case 'primary':
      return [`as lines, ${o} and polymer`, `util.chainbow ${o}`];
    case 'secondary':
      return [`as cartoon, ${o} and polymer`, `util.cbss ${o}`];
    case 'tertiary':
      return [
        `as cartoon, ${o} and polymer`,
        `show sticks, ${o} and organic`,
        `color by polarity, ${o}`,
      ];
    case 'quaternary':
      return [
        ...(facts?.assemblies.length ? [`set assembly, ${facts.assemblies[0]!.id}, ${o}`] : []),
        `as cartoon, ${o} and polymer`,
        `show sticks, ${o} and organic`,
        `util.cbc ${o}`,
      ];
  }
}

/** What to say about a level, using the protein that is loaded. */
export function levelText(
  level: Level,
  summary: ObjectSummary | null,
  facts: EntryFacts | null,
): readonly string[] {
  const chains = summary?.chains.length ?? 0;
  const residues = summary?.residues ?? 0;
  const name = summary?.title || summary?.name || 'this structure';
  switch (level) {
    case 'primary':
      return [
        'The primary structure is the order of the amino acids, written from the amino end to the carboxyl end. It is set by the gene, and everything else follows from it.',
        residues > 0
          ? `${name} has ${count(residues, 'residue')} in ${count(chains, 'chain')}. The strip under the viewport is that sequence; the chain is drawn as lines here, coloured from blue at its start to red at its end so you can follow the order.`
          : 'The strip under the viewport shows the sequence of each chain.',
        ...(facts && facts.missing > 0
          ? [
              `${count(facts.missing, 'residue')} of the sequence couldn’t be seen in the experiment, so the drawing has gaps where the sequence does not.`,
            ]
          : []),
      ];
    case 'secondary':
      return [
        'Secondary structure is the local, repeating shape of the backbone, held together by hydrogen bonds between backbone N−H and C=O groups — not by the side chains.',
        'In an α-helix each N−H donates to the C=O four residues back, and the chain turns once every 3.6 residues. In a β-sheet the bonds run sideways between strands lying next to each other. Everything else is called loop, which is where the turns and often the work happen.',
        'Helices are drawn as ribbons and strands as arrows, coloured by what they are. Show the backbone hydrogen bonds to see what holds them.',
      ];
    case 'tertiary':
      return [
        'Tertiary structure is how one whole chain folds in three dimensions: which helices and strands pack against which, and what ends up in the middle.',
        'It is held by the side chains. Greasy residues gather in a core away from water, polar ones stay on the surface, and a few specific hydrogen bonds, salt bridges and disulfide bonds pin it in place. Colouring by polarity shows that arrangement: orange inside, blue and purple out.',
        'Turn the structure and look for the core — in most soluble proteins the inside is almost all nonpolar.',
      ];
    case 'quaternary':
      return [
        'Quaternary structure is how several folded chains come together into one working molecule, and how they talk to each other once they have.',
        chains > 1
          ? `This one has ${count(chains, 'chain')}, each coloured separately. Where two chains meet, the same forces that hold one chain together hold them to each other.`
          : 'A protein with only one chain has no quaternary structure. Many such proteins still work as part of a larger complex.',
        ...(facts && facts.assemblies.length > 0
          ? [
              `The file lists the asymmetric unit of the crystal, which isn’t the working molecule here: the depositors say it is ${facts.assemblies[0]!.form || 'a larger assembly'}, and that is what is now on screen.`,
            ]
          : []),
      ];
  }
}
