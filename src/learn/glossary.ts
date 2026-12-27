/**
 * Short definitions for the words the panels use, shown on hover and at length in the Learn
 * panel (E13-S8). Written for someone in their second year, not for a referee.
 */
export interface Term {
  /** The key that `<Term name="…">` uses. */
  readonly name: string;
  readonly title: string;
  /** One or two sentences, for a tooltip. */
  readonly short: string;
  /** The longer explanation, in paragraphs. */
  readonly long: readonly string[];
  /** Other terms worth reading next. */
  readonly see?: readonly string[];
}

const TERMS: readonly Term[] = [
  {
    name: 'b-factor',
    title: 'B-factor',
    short:
      'How much an atom moves or how unsure its position is, in Å². Low means the atom sits still, high means it is blurred or poorly seen.',
    long: [
      'When a crystal is measured, each atom’s electron cloud is smeared out by movement and by small differences between the copies in the crystal. The B-factor, also called the temperature factor or the atomic displacement parameter, says how wide that smear is, in square ångströms.',
      'Side chains that stick out into water usually have high B-factors; atoms buried in the core usually have low ones. A whole loop with high B-factors is a sign that the model there is a guess at one of many shapes.',
      'In a predicted model the same column holds pLDDT instead, which runs the other way: high is good.',
    ],
    see: ['occupancy', 'plddt', 'resolution'],
  },
  {
    name: 'occupancy',
    title: 'Occupancy',
    short:
      'The share of the copies in the crystal where the atom really is at that place, from 0 to 1.',
    long: [
      'An atom that sits in the same place in every copy of the molecule has an occupancy of 1. Where a side chain takes two positions, each gets a share — 0.6 and 0.4, say — and the shares add up to 1.',
      'Occupancies below 1 are a hint that what you see is an average over many molecules, not a photograph of one.',
    ],
    see: ['alternate-location', 'b-factor'],
  },
  {
    name: 'resolution',
    title: 'Resolution',
    short:
      'How much detail the experiment could see, in ångströms. Smaller is better: at 1.2 Å single atoms show, at 3.5 Å only the shape of the chain.',
    long: [
      'Resolution says how far apart two features must be before the experiment can tell them apart. It is quoted in ångströms, and a smaller number is a sharper picture.',
      'Below about 1.5 Å you can see individual atoms, and even some hydrogens. Between 1.5 and 2.5 Å side chains are clear and waters can be placed. Between 2.5 and 3.5 Å the backbone is sure but side-chain ends are modelled by what is likely, not by what was seen. Above 3.5 Å only the fold and the position of large groups can be trusted.',
      'A model is always an interpretation of the data. The resolution tells you how much of it the data pinned down.',
    ],
    see: ['r-free', 'b-factor'],
  },
  {
    name: 'r-free',
    title: 'R-work and R-free',
    short:
      'How well the model matches the measurements. R-free is measured against data held back from fitting, so it is the honest one.',
    long: [
      'Refinement adjusts the model until the diffraction it would give matches what was measured. R-work is the remaining disagreement, as a fraction: 0.20 means 20 per cent off.',
      'A model with enough parameters can be bent to fit noise, so about 5 per cent of the measurements are set aside and never used for fitting. R-free is the disagreement against those. For a good structure R-free is near 0.2 and within about 0.05 of R-work; a much larger gap means the model has been over-fitted.',
      'Entries from before the early 1990s have no R-free: the idea came later.',
    ],
    see: ['resolution'],
  },
  {
    name: 'asymmetric-unit',
    title: 'Asymmetric unit',
    short:
      'The part of the crystal that the file lists. Repeating it by the crystal’s symmetry builds everything else.',
    long: [
      'A crystal is one arrangement repeated over and over. The asymmetric unit is the smallest piece that symmetry does not relate to itself, and it is what a PDB file actually contains.',
      'It need not be the molecule that works in a cell: it can hold half of a dimer, or two copies of a protein that is a monomer in solution. That is what biological assemblies are for.',
    ],
    see: ['biological-assembly', 'unit-cell'],
  },
  {
    name: 'biological-assembly',
    title: 'Biological assembly',
    short:
      'The set of chains that make up the working molecule, built from the file’s own instructions.',
    long: [
      'Depositors say which chains, and which symmetry copies of them, form the molecule as it works in a cell. Heme can build that arrangement from the file.',
      'Haemoglobin is the standard example: the file lists four chains that are also the assembly, while many entries list one chain whose assembly is a dimer or a ring of twelve.',
    ],
    see: ['asymmetric-unit'],
  },
  {
    name: 'unit-cell',
    title: 'Unit cell',
    short: 'The box that repeats in all three directions to build the crystal.',
    long: [
      'The unit cell is given by three lengths and three angles. Stacking copies of it fills space and reproduces the crystal, and the symmetry inside it relates the copies of the molecule.',
      'Contacts between molecules in a crystal are often accidents of packing rather than real biology, which is worth remembering before reading much into them.',
    ],
    see: ['asymmetric-unit'],
  },
  {
    name: 'alternate-location',
    title: 'Alternate location (altloc)',
    short:
      'Where the data show a residue in two or more positions, each is stored separately and labelled A, B, …',
    long: [
      'A crystal holds many copies of the molecule, and a flexible side chain may sit one way in some and another way in others. Rather than averaging them, the model keeps both, labelled A and B, with occupancies that add up to 1.',
      'Heme uses the first position for measuring and for finding contacts, since the positions are alternatives and cannot touch each other.',
    ],
    see: ['occupancy'],
  },
  {
    name: 'heteroatom',
    title: 'Heteroatom (HETATM)',
    short:
      'An atom that is not part of a standard protein or nucleic acid residue: a ligand, an ion, a sugar or a water.',
    long: [
      'PDB files mark atoms of the polymer with ATOM and everything else with HETATM. The label says how the file is written, not how important the atom is: the heme group of haemoglobin and the water in a channel are both heteroatoms.',
      'Modified residues of a chain, such as a phosphoserine, are also written as heteroatoms although they sit in the middle of the polymer.',
    ],
    see: ['ligand'],
  },
  {
    name: 'ligand',
    title: 'Ligand',
    short: 'A small molecule bound to the protein: a substrate, a drug, a cofactor or an ion.',
    long: [
      'Each ligand has a three- or five-character component id, such as HEM for heme or ATP, and the PDB keeps a dictionary of what those ids mean.',
      'Some ligands are the point of the structure, some are cofactors the protein needs, and some are only leftovers of how the crystal was grown — buffers, cryoprotectants and salts.',
    ],
    see: ['heteroatom', 'binding-site'],
  },
  {
    name: 'binding-site',
    title: 'Binding site',
    short: 'The residues that touch a bound molecule.',
    long: [
      'A binding site is not marked in the coordinates: it is worked out from what is near the ligand. Heme lists the residues within a few ångströms and the hydrogen bonds, salt bridges and greasy contacts between them.',
      'An active site is a binding site where chemistry happens, and its residues are usually conserved across species.',
    ],
    see: ['ligand', 'hydrogen-bond'],
  },
  {
    name: 'sasa',
    title: 'Solvent-accessible surface area (SASA)',
    short: 'The area a rolling water molecule can reach, in Å². It says how exposed a residue is.',
    long: [
      'Imagine rolling a ball the size of a water molecule, 1.4 Å across, over the structure. The surface traced by the ball’s centre is the solvent-accessible surface, and its area per residue says how much of that residue is out in the open.',
      'Comparing a residue’s area with the same residue alone gives a relative figure: below about 20 per cent counts as buried. Comparing the area of two chains apart and together says how much surface they hide between them, which is a measure of how large the interface is.',
    ],
    see: ['binding-site'],
  },
  {
    name: 'rmsd',
    title: 'RMSD',
    short:
      'The root-mean-square distance between matching atoms of two structures after they are laid on top of each other, in ångströms.',
    long: [
      'To compare two structures you first superpose them, then measure how far each pair of matching atoms ends up apart, square those distances, average and take the root. Squaring means a few badly placed atoms weigh heavily.',
      'For the same protein in two crystals, an RMSD of under 1 Å over the backbone means the fold is the same. Two to three ångströms usually means a real change in shape, and above that the comparison may be matching the wrong things.',
    ],
    see: ['resolution'],
  },
  {
    name: 'phi-psi',
    title: 'φ and ψ',
    short:
      'The two angles that the backbone can turn around at each residue. They decide whether it forms a helix, a strand or a loop.',
    long: [
      'The peptide bond itself is flat, so the backbone bends only around the two bonds either side of each Cα: φ (phi) around N−Cα and ψ (psi) around Cα−C.',
      'Most pairs of angles are impossible because atoms would run into each other. Plotting φ against ψ gives the Ramachandran plot, where the allowed regions are a patch for right-handed helices and a larger patch for strands. Glycine, which has no side chain, can go where others cannot; proline is tied to a narrow range.',
    ],
    see: ['ramachandran', 'secondary-structure'],
  },
  {
    name: 'ramachandran',
    title: 'Ramachandran plot',
    short: 'A map of the backbone angles φ and ψ, with the regions that are physically possible.',
    long: [
      'Each residue is a point. Points fall into the helix and strand regions; a point in an empty region is either an unusual residue doing something interesting, or a mistake in the model.',
      'Glycine and proline have their own maps, and so do the residues just before a proline, because what is allowed depends on the neighbours.',
    ],
    see: ['phi-psi'],
  },
  {
    name: 'rotamer',
    title: 'Rotamer',
    short:
      'One of the shapes a side chain is usually found in, given by its χ angles. Libraries list them with how often each is seen.',
    long: [
      'A side chain can turn around each of its single bonds, but the turns are not free: staggered arrangements are far more common than eclipsed ones, so side chains cluster into a handful of shapes called rotamers.',
      'Rotamer libraries are counted from thousands of well-resolved structures. Heme uses the central values of the Top8000 library, so a side chain it builds starts in a shape that proteins really use.',
    ],
    see: ['phi-psi', 'clash'],
  },
  {
    name: 'clash',
    title: 'Clash',
    short:
      'Two atoms closer than their van der Waals shells allow, which means they cannot both be there.',
    long: [
      'Every atom behaves as though it has a soft shell of a certain radius. When two atoms that are not bonded overlap by more than a few tenths of an ångström, something is wrong — in a model, or in the change you have just made.',
      'Atoms that make a hydrogen bond legitimately come closer than their shells, so they are allowed more room before it counts as a clash.',
    ],
    see: ['rotamer', 'hydrogen-bond'],
  },
  {
    name: 'hydrogen-bond',
    title: 'Hydrogen bond',
    short:
      'A shared hydrogen between a donor (N, O or S with a hydrogen) and an acceptor (a lone pair), about 2.5 to 3.5 Å between the heavy atoms.',
    long: [
      'Hydrogen bonds hold helices and sheets together, hold ligands in their sites, and hold water to everything. One is worth a few kilojoules per mole — weak next to a covalent bond, but there are thousands of them.',
      'Most crystal structures have no hydrogens in them, so Heme, like other viewers, works hydrogen bonds out from the heavy atoms: which could donate, which could accept, how far apart they are and at what angle.',
    ],
    see: ['salt-bridge', 'secondary-structure'],
  },
  {
    name: 'salt-bridge',
    title: 'Salt bridge',
    short:
      'A hydrogen bond between groups of opposite charge, such as a lysine’s −NH₃⁺ and an aspartate’s −COO⁻.',
    long: [
      'Salt bridges are hydrogen bonds with an electrostatic attraction on top, so they are stronger — but only where water is kept out. On an open surface, water competes for both partners and the gain is small.',
      'Haemoglobin’s T state is held by a network of salt bridges that break as it takes up oxygen, which is what makes its binding cooperative.',
    ],
    see: ['hydrogen-bond'],
  },
  {
    name: 'pi-stacking',
    title: 'π stacking',
    short:
      'Two aromatic rings held face to face or edge to face by their electron clouds, about 3.5 to 5 Å apart.',
    long: [
      'The flat rings of phenylalanine, tyrosine, tryptophan, histidine and of nucleotide bases attract one another. Perfectly parallel rings offset sideways, or one ring standing on the edge of another, are the two usual arrangements.',
      'Stacking holds the bases of a double helix on top of each other, and is a common way for a drug to sit in a protein’s pocket.',
    ],
    see: ['hydrogen-bond'],
  },
  {
    name: 'secondary-structure',
    title: 'Secondary structure',
    short:
      'The regular local shapes of the backbone: α-helices and β-strands, held by hydrogen bonds between backbone atoms.',
    long: [
      'In an α-helix each backbone N−H donates to the C=O four residues earlier, and the chain turns once every 3.6 residues. In a β-sheet the hydrogen bonds run between strands that lie side by side, either in the same direction or in opposite ones.',
      'Everything else is called loop or coil, which does not mean disordered: loops are where turns happen, and often where the work is done.',
      'Files usually say which residues are in helices and strands; Heme can also work it out from the coordinates with DSSP.',
    ],
    see: ['hydrogen-bond', 'phi-psi'],
  },
  {
    name: 'plddt',
    title: 'pLDDT',
    short:
      'How sure a predicted model is of each residue, from 0 to 100. Above 90 is very good, below 50 usually means no fixed shape at all.',
    long: [
      'AlphaFold and similar programs report a confidence for every residue, stored where a crystal structure keeps its B-factor. It estimates how well the local shape would agree with an experimental structure.',
      'Above 90 the backbone and most side chains can be trusted. Between 70 and 90 the backbone is good. Between 50 and 70 treat it with care, and below 50 the residue is often part of a region that has no single shape until it binds something.',
      'Confidence is not the same as correctness: a model can be confidently wrong, above all where a protein changes shape or needs a partner.',
    ],
    see: ['b-factor', 'resolution'],
  },
  {
    name: 'nmr-ensemble',
    title: 'NMR ensemble',
    short:
      'A set of models, all fitting the same measurements. Where they differ, the structure is uncertain or genuinely moving.',
    long: [
      'NMR measures distances and angles in solution rather than a picture in a crystal. Many models are calculated that all satisfy those measurements, and the file keeps a representative set — often 10 or 20.',
      'Heme calls them states and can show them one at a time or all at once. Parts where the models agree are well determined; parts where they fan out are not.',
    ],
    see: ['resolution'],
  },
  {
    name: 'uniprot',
    title: 'UniProt',
    short:
      'The reference database of protein sequences, with what is known about each: function, active sites, modifications and variants.',
    long: [
      'A PDB entry holds coordinates for one experiment; UniProt holds what is known about the protein itself, by accession — P69905 for human haemoglobin α, say.',
      'A structure’s file says how each chain lines up with its UniProt sequence, so annotations numbered there can be mapped onto the residues you see. The numbering often differs: a construct may start at a different place, or lack a signal peptide.',
    ],
    see: ['binding-site'],
  },
  {
    name: 'entity',
    title: 'Entity',
    short:
      'One distinct molecule in a file. Four identical chains are one entity with four copies.',
    long: [
      'Files describe their contents as entities: each protein or nucleic acid sequence, each kind of ligand, each ion, and water. The chains are instances of them.',
      'Haemoglobin has two protein entities — α and β — in two copies each, one ligand entity for the heme, and water.',
    ],
    see: ['asymmetric-unit', 'ligand'],
  },
];

const BY_NAME = new Map(TERMS.map((term) => [term.name, term]));

export const glossary = (): readonly Term[] => TERMS;

export function term(name: string): Term | null {
  return BY_NAME.get(name) ?? null;
}
