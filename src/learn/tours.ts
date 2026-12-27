/**
 * Guided tours (E13-S6): a sequence of scenes, each with narration and a few Heme commands that
 * set it up. The commands are the same ones a person could type, so the log shows how every view
 * was made and anyone can step off the tour and carry on by hand.
 */
export interface TourStep {
  readonly title: string;
  /** Narration: a few sentences, in the second person. */
  readonly text: string;
  /** The entries that are on screen. The tour's others are turned off. */
  readonly shows: readonly string[];
  /** Run in order after what `stepCommands` puts before them. They assume the entries are loaded. */
  readonly commands: readonly string[];
}

export interface Tour {
  /** What the command opens it by, as in `tour oxygen`. */
  readonly id: string;
  readonly title: string;
  readonly about: string;
  /** What to load before the first step, in this order. */
  readonly entries: readonly string[];
  readonly steps: readonly TourStep[];
}

/** What every tour calls its dashed lines, so that the next step can take them away. */
export const TOUR_BONDS = 'tour_bonds';

const TOURS: readonly Tour[] = [
  {
    id: 'oxygen',
    title: 'Carrying oxygen: myoglobin and haemoglobin',
    about:
      'One chain with one heme, then four of them working together. Ends with the change of shape that makes haemoglobin’s binding cooperative.',
    entries: ['1MBO', '4HHB', '2DN1'],
    steps: [
      {
        title: 'One chain, one pocket',
        text: 'Myoglobin stores oxygen in muscle. It is a single chain of 153 residues, almost all of it α-helix, folded around one heme group. Turn it around: the fold is a box of helices with the heme slotted into one side.',
        shows: ['1MBO'],
        commands: [
          'as cartoon, 1MBO and polymer',
          'color grey70, 1MBO and polymer',
          'show sticks, 1MBO and resn HEM',
          'color #e5484d, 1MBO and resn HEM',
          'orient 1MBO and polymer',
        ],
      },
      {
        title: 'The heme, and the iron in the middle',
        text: 'The heme is a flat ring of carbon and nitrogen, a porphyrin, with an iron held at its centre by four nitrogens. The iron is what oxygen binds to. It can make six bonds and the ring takes four of them, which leaves one above the ring and one below.',
        shows: ['1MBO'],
        commands: [
          'show sticks, 1MBO and resn HEM',
          'show spheres, 1MBO and resn HEM and name FE',
          'set sphere_scale, 0.3, 1MBO',
          'color by element, 1MBO and resn HEM',
          'orient 1MBO and resn HEM',
        ],
      },
      {
        title: 'Held from below by a histidine',
        text: 'The fifth bond goes to a histidine of the protein, number 93: the proximal histidine. It anchors the heme and leaves the sixth position free. Being buried matters too. Two free hemes in water meet with an oxygen between them, and the iron ends up as Fe(III), which can’t bind oxygen. Inside the protein they never meet.',
        shows: ['1MBO'],
        commands: [
          'show cartoon, 1MBO and polymer and resi 82-97',
          'color grey50, 1MBO and polymer',
          'show sticks, 1MBO and (resn HEM or resi 93)',
          'show spheres, 1MBO and resn HEM and name FE',
          'set sphere_scale, 0.3, 1MBO',
          'color by element, 1MBO and (resn HEM or resi 93)',
          `interactions 1MBO and resi 93, 1MBO and resn HEM, metal, ${TOUR_BONDS}`,
          'label 1MBO and resi 93 and name CA, resn+resi',
          //  The ring from its edge, so that what is above and below it shows.
          'orient 1MBO and resn HEM',
          'turn x, -90',
        ],
      },
      {
        title: 'Oxygen in the sixth position',
        text: 'This entry was measured with oxygen bound, so you can see it on the sixth position, tilted rather than standing straight up. Histidine 64, the distal histidine, is close enough to make a hydrogen bond to it. That steadies oxygen but does little for carbon monoxide, which a bare heme would prefer by a far larger margin than myoglobin does.',
        shows: ['1MBO'],
        commands: [
          'show cartoon, 1MBO and polymer and resi 58-97',
          'color grey50, 1MBO and polymer',
          'show sticks, 1MBO and (resn HEM or resn OXY or resi 64+93)',
          'show spheres, 1MBO and resn HEM and name FE',
          'set sphere_scale, 0.3, 1MBO',
          'color by element, 1MBO and (resn HEM or resn OXY or resi 64+93)',
          `interactions 1MBO and resn OXY, 1MBO and resi 64, hbond, ${TOUR_BONDS}`,
          'label 1MBO and resi 64+93 and name CA, resn+resi',
          'orient 1MBO and resn HEM',
          'turn x, -90',
        ],
      },
      {
        title: 'Four chains instead of one',
        text: 'Haemoglobin carries oxygen in blood. It has two α chains and two β chains, each folded almost exactly like myoglobin and each with its own heme. It must pick oxygen up in the lungs and let it go in the tissues, and to do both well the four have to influence each other.',
        shows: ['4HHB'],
        commands: [
          'as cartoon, 4HHB and polymer',
          'util.cbc 4HHB',
          'show sticks, 4HHB and resn HEM',
          'color by element, 4HHB and resn HEM',
          'orient 4HHB and polymer',
        ],
      },
      {
        title: 'The T state, held by salt bridges',
        text: 'No oxygen is bound here. This is the tense, or T, state. Think of the molecule as two halves, each an α and a β chain, coloured red and grey. Salt bridges across the middle, many of them at the ends of the chains, hold the halves in an arrangement in which the hemes bind oxygen poorly.',
        shows: ['4HHB'],
        commands: [
          'as cartoon, 4HHB and polymer',
          'set cartoon_transparency, 0.6, 4HHB',
          'color #e5484d, 4HHB and chain A+B',
          'color grey70, 4HHB and chain C+D',
          'show sticks, 4HHB and polymer and ((chain A+C and resi 1+40+126+127+141) or (chain B+D and resi 94+146))',
          `interactions 4HHB and polymer and chain A+B, 4HHB and polymer and chain C+D, salt_bridge, ${TOUR_BONDS}`,
          'orient 4HHB and polymer',
          'zoom 4HHB and polymer and ((chain A+C and resi 1+40+126+127+141) or (chain B+D and resi 94+146))',
        ],
      },
      {
        title: 'The R state, with oxygen on',
        text: 'Here every heme has its oxygen. Binding it moves the iron into the plane of the heme. The iron pulls the proximal histidine along, and that pulls the helix it belongs to. The salt bridges between the halves give way, and the molecule settles into the relaxed, or R, state, which binds oxygen more than a hundred times more tightly.',
        shows: ['2DN1'],
        commands: [
          'set assembly, 1, 2DN1',
          'as cartoon, 2DN1 and polymer',
          'util.cbc 2DN1',
          'show sticks, 2DN1 and resn HEM',
          'show spheres, 2DN1 and resn OXY',
          'color by element, 2DN1 and (resn HEM or resn OXY)',
          'orient 2DN1 and polymer',
        ],
      },
      {
        title: 'One state on top of the other',
        text: 'The T state is grey and the R state is red. One half of each molecule has been laid on the other, and there they fit closely. Look at the other half: it has turned by about 15° and slid along. So each oxygen that binds pushes the molecule towards the state that likes the next one more. That is cooperativity, and it bends the binding curve into an S.',
        shows: ['4HHB', '2DN1'],
        commands: [
          //  Both halves of the assembly are called A and B, so only the file’s own half is fitted.
          'set assembly, off, 2DN1',
          'align 2DN1 and polymer and chain A+B, 4HHB and polymer and chain A+B',
          'set assembly, 1, 2DN1',
          'as ribbon, (4HHB or 2DN1) and polymer',
          'color grey60, 4HHB',
          'color #e5484d, 2DN1',
          'orient 4HHB and polymer',
        ],
      },
    ],
  },
  {
    id: 'triad',
    title: 'The catalytic triad of chymotrypsin',
    about:
      'Three residues from different parts of the sequence, brought together by the fold, that cut other proteins.',
    entries: ['4CHA'],
    steps: [
      {
        title: 'A digestive enzyme, in two β-barrels',
        text: 'Chymotrypsin cuts proteins in the small intestine. Its fold is two β-barrels, and the active site lies in the cleft between them. The pancreas makes it as an inactive single chain, chymotrypsinogen, and cuts in that chain switch it on. That is why one enzyme has three chains here.',
        shows: ['4CHA'],
        commands: [
          'as cartoon, 4CHA and polymer and chain A+B+C',
          'util.cbss 4CHA',
          'orient 4CHA and polymer and chain A+B+C',
        ],
      },
      {
        title: 'Three residues that are not neighbours',
        text: 'Histidine 57, aspartate 102 and serine 195 are far apart in the sequence: the serine isn’t even in the same chain as the other two any more. The fold puts them side by side. Together they are the catalytic triad.',
        shows: ['4CHA'],
        commands: [
          'as cartoon, 4CHA and polymer and chain A+B+C',
          'set cartoon_transparency, 0.6, 4CHA',
          'color grey40, 4CHA',
          'show sticks, 4CHA and chain B+C and resi 57+102+195',
          'color by element, 4CHA and chain B+C and resi 57+102+195',
          'label 4CHA and chain B+C and resi 57+102+195 and name CA, resn+resi',
          'orient 4CHA and chain B+C and resi 57+102+195',
          'zoom 4CHA and chain B+C and resi 57+102+195, 6',
        ],
      },
      {
        title: 'A relay that makes the serine sharp',
        text: 'On its own, a serine’s −OH hardly reacts. Here the histidine takes the proton from it as it attacks, and the aspartate holds the histidine the right way round and steadies the positive charge it picks up. Follow the hydrogen bonds from aspartate to histidine to serine: they form a line.',
        shows: ['4CHA'],
        commands: [
          'show sticks, 4CHA and chain B+C and resi 57+102+195',
          'color by element, 4CHA and chain B+C and resi 57+102+195',
          `interactions 4CHA and chain B and resi 57 and sidechain, 4CHA and chain B+C and resi 102+195 and sidechain, hbond, ${TOUR_BONDS}`,
          'label 4CHA and chain B+C and resi 57+102+195 and name CA, resn+resi',
          'orient 4CHA and chain B+C and resi 57+102+195',
        ],
      },
      {
        title: 'Where the cut happens',
        text: 'The triad is red. The serine attacks the peptide bond’s carbonyl carbon, and the backbone N−H groups of residues 193 and 195, in blue, hold the negative oxygen that forms: the oxyanion hole. Beside them is a deep, greasy pocket. Phenylalanine, tyrosine and tryptophan fit in it, so chymotrypsin cuts after those. Turn the molecule a little to look in: the yellow at the bottom is serine 189.',
        shows: ['4CHA'],
        commands: [
          // Not a surface: in this crystal the second molecule covers the cleft and would leave a hole.
          'as spheres, 4CHA and polymer and chain A+B+C',
          'color grey70, 4CHA',
          'color yellow, 4CHA and chain C and resi 189',
          'color #e5484d, 4CHA and chain B+C and resi 57+102+195 and sidechain',
          'color #4a9ff0, 4CHA and chain C and resi 193+195 and name N',
          'orient 4CHA and chain B+C and resi 57+102+189+193+195',
          'turn y, 180',
          'zoom 4CHA and polymer and chain A+B+C',
        ],
      },
    ],
  },
  {
    id: 'lysozyme',
    title: 'Lysozyme and its substrate',
    about:
      'The first enzyme whose structure was solved, with a piece of sugar chain lying in the groove where it cuts.',
    entries: ['1HEW'],
    steps: [
      {
        title: 'A groove across the whole protein',
        text: 'Lysozyme breaks the sugar chains of bacterial cell walls. It is in tears and in egg white, which this one came from. A groove runs right across the molecule, with room for six sugar rings at sites called A to F. A chain of three sugars lies in one end of it.',
        shows: ['1HEW'],
        commands: [
          'as surface, 1HEW and polymer',
          'color grey70, 1HEW and polymer',
          'show sticks, 1HEW and resn NAG',
          'color by element, 1HEW and resn NAG',
          'orient 1HEW and (resn NAG or resi 35+52)',
          'zoom 1HEW',
        ],
      },
      {
        title: 'The sugars in the groove',
        text: 'The three rings are in sites A, B and C. Hydrogen bonds hold them along the groove, and one ring lies flat against tryptophan 62. No single contact is strong. An enzyme that grips a long chain does it with many small holds.',
        shows: ['1HEW'],
        commands: [
          'as cartoon, 1HEW and polymer',
          'set cartoon_transparency, 0.7, 1HEW',
          'color grey40, 1HEW and polymer',
          'show sticks, 1HEW and (resn NAG or byres polymer within 4 of (1HEW and resn NAG))',
          'color by element, 1HEW and (resn NAG or byres polymer within 4 of (1HEW and resn NAG))',
          `interactions 1HEW and resn NAG, 1HEW and polymer, hbond, ${TOUR_BONDS}`,
          'orient 1HEW and resn NAG',
        ],
      },
      {
        title: 'Two acids beside the bond that is cut',
        text: 'Glutamate 35 and aspartate 52 face each other across the groove, just past the end of the sugars. A longer chain would run on between them and be cut there, between sites D and E. These three sugars stop short, so the enzyme holds them for a long time and hardly cuts them. That is how the complex could be photographed at all.',
        shows: ['1HEW'],
        commands: [
          'as cartoon, 1HEW and polymer',
          'set cartoon_transparency, 0.6, 1HEW',
          'color grey40, 1HEW and polymer',
          'show sticks, 1HEW and (resn NAG or resi 35+52)',
          'color by element, 1HEW and resn NAG',
          'color #e5484d, 1HEW and resi 35+52',
          'label 1HEW and resi 35+52 and name CA, resn+resi',
          'orient 1HEW and (resn NAG or resi 35+52)',
        ],
      },
      {
        title: 'Same acid group, different surroundings',
        text: 'Both side chains end in the same −COOH, but only one keeps its proton when lysozyme is at work. Aspartate 52 has polar neighbours and is charged. Glutamate 35 sits among greasy ones, in orange, where a charge is costly, so its pKa rises to about 6. The glutamate gives its proton to the sugar that leaves, and the aspartate steadies the half that stays.',
        shows: ['1HEW'],
        commands: [
          'show sticks, 1HEW and byres polymer within 4.5 of (1HEW and resi 35+52 and sidechain)',
          'color by polarity, 1HEW and polymer',
          'color #e5484d, 1HEW and resi 35+52',
          'label 1HEW and resi 35+52 and name CA, resn+resi',
          'orient 1HEW and byres polymer within 4.5 of (1HEW and resi 35+52 and sidechain)',
        ],
      },
    ],
  },
  {
    id: 'dna',
    title: 'The DNA double helix',
    about: 'Base pairs, two grooves, and how a protein can read a sequence without opening it.',
    entries: ['1BNA'],
    steps: [
      {
        title: 'Twelve base pairs of B-DNA',
        text: 'This was the first full turn of ordinary B-form DNA to be seen in a crystal: two strands of twelve nucleotides that run in opposite directions. Look down the helix and follow one strand. It turns clockwise as it goes away from you, from either end, and that is what right-handed means.',
        shows: ['1BNA'],
        commands: [
          'as cartoon, 1BNA and polymer',
          'show sticks, 1BNA and polymer',
          'util.cbc 1BNA',
          'orient 1BNA and polymer',
        ],
      },
      {
        title: 'Sugar and phosphate outside, bases inside',
        text: 'The phosphates are red. Each has a negative charge, and they are all on the outside, where water and positive ions surround them. The bases, in yellow, are flat and stacked on each other like coins, away from the water. That stacking does at least as much as the pairing to hold the helix together.',
        shows: ['1BNA'],
        commands: [
          'show sticks, 1BNA and polymer',
          'color grey60, 1BNA and polymer',
          'color yellow, 1BNA and polymer and sidechain',
          'show spheres, 1BNA and polymer and name P+OP1+OP2',
          'set sphere_scale, 0.5, 1BNA',
          'color #e5484d, 1BNA and polymer and name P+OP1+OP2',
          'orient 1BNA and polymer',
        ],
      },
      {
        title: 'A pairs with T',
        text: 'Look at a single pair from above: adenine on one strand, thymine on the other. Two hydrogen bonds hold them, each about 3 Å long. The bases are flat and lie side by side in one plane, with their flat faces free for the pairs above and below.',
        shows: ['1BNA'],
        commands: [
          'show sticks, 1BNA and polymer and resi 6+19',
          'color by element, 1BNA and polymer',
          `distance ${TOUR_BONDS}, 1BNA and chain A and resi 6 and name N1+N6, 1BNA and chain B and resi 19 and name N3+O4, 3.25`,
          "label 1BNA and polymer and resi 6+19 and name C1', resn+resi",
          'orient 1BNA and polymer and resi 6+19',
        ],
      },
      {
        title: 'G pairs with C',
        text: 'Guanine and cytosine make three hydrogen bonds, one more than A and T. The pair is just as wide, so the backbones stay the same distance apart whatever the sequence. And since each base fits only one partner, either strand is enough to rebuild the other.',
        shows: ['1BNA'],
        commands: [
          'show sticks, 1BNA and polymer and resi 4+21',
          'color by element, 1BNA and polymer',
          `distance ${TOUR_BONDS}, 1BNA and chain A and resi 4 and name N1+N2+O6, 1BNA and chain B and resi 21 and name N3+N4+O2, 3`,
          "label 1BNA and polymer and resi 4+21 and name C1', resn+resi",
          'orient 1BNA and polymer and resi 4+21',
        ],
      },
      {
        title: 'The major and the minor groove',
        text: 'The two backbones aren’t opposite each other, so one gap between them is wide and the other narrow. What the bases show in the wide, major groove is blue, and in the minor groove red. In the major groove all four pairs look different, and that is where most proteins read the sequence. In the minor groove A–T looks nearly like T–A.',
        shows: ['1BNA'],
        commands: [
          'as surface, 1BNA and polymer',
          'color grey70, 1BNA and polymer',
          'color #4a9ff0, 1BNA and polymer and name N7+C8+C5+C6+O6+N6+N4+O4+C7 and sidechain',
          'color #e5484d, 1BNA and polymer and name N3+C2+N2+O2 and sidechain',
          'orient 1BNA and polymer',
        ],
      },
    ],
  },
  {
    id: 'gfp',
    title: 'Green fluorescent protein',
    about: 'A barrel of eleven strands around a dye that the protein makes out of itself.',
    entries: ['1EMA'],
    steps: [
      {
        title: 'A barrel with a lid',
        text: 'GFP comes from a jellyfish. Eleven β-strands wrap into a closed barrel, short loops cap both ends, and one helix runs up the middle. The barrel is a container, and what matters is inside it.',
        shows: ['1EMA'],
        commands: [
          'as cartoon, 1EMA and polymer',
          'util.cbss 1EMA',
          'orient 1EMA and polymer',
          'turn z, 90',
        ],
      },
      {
        title: 'The part that glows',
        text: 'The dye, or chromophore, was once three ordinary residues of the central helix: numbers 65, 66 and 67. Once the protein has folded they react with each other, and then with oxygen, without the help of an enzyme. In jellyfish they are serine, tyrosine and glycine. This version has threonine at 65, a change that makes it brighter. The file lists the result as one residue, CRO.',
        shows: ['1EMA'],
        commands: [
          'as cartoon, 1EMA and polymer',
          'set cartoon_transparency, 0.6, 1EMA',
          'color grey40, 1EMA and polymer',
          'show sticks, 1EMA and resn CRO',
          'color by element, 1EMA and resn CRO',
          'orient 1EMA and resn CRO',
          'zoom 1EMA and resn CRO, 6',
        ],
      },
      {
        title: 'Why the barrel matters',
        text: 'Cut out of the protein, the same chromophore hardly glows: it twists, and the energy it took in goes as heat. Packed inside the barrel it can’t twist, and water and oxygen are kept away, so the energy leaves as green light. The surface is see-through here, so you can tell how far inside it sits.',
        shows: ['1EMA'],
        commands: [
          'as surface, 1EMA and polymer',
          'color grey70, 1EMA and polymer',
          'show spheres, 1EMA and resn CRO',
          'color #3dd68c, 1EMA and resn CRO',
          'set transparency, 0.6, 1EMA',
          'orient 1EMA and polymer',
          'turn z, 90',
        ],
      },
      {
        title: 'The neighbours that tune the colour',
        text: 'The side chains around the chromophore, and a few buried waters, decide where its proton sits and which colours it takes in and gives out. Yellow variants put a tyrosine at 203, flat against the ring. Blue and cyan ones change the ring itself, with a histidine or a tryptophan at 66.',
        shows: ['1EMA'],
        commands: [
          'show sticks, 1EMA and resn CRO',
          'show sticks, 1EMA and byres ((1EMA and not resn CRO) within 3.6 of (1EMA and resn CRO))',
          'show nb_spheres, 1EMA and byres ((1EMA and not resn CRO) within 3.6 of (1EMA and resn CRO)) and solvent',
          'color by element, 1EMA',
          'color #3dd68c, 1EMA and resn CRO and element C',
          `interactions 1EMA and resn CRO, 1EMA and not resn CRO, hbond, ${TOUR_BONDS}`,
          'label 1EMA and resi 94+96+148+203+222 and name CA, resn+resi',
          'orient 1EMA and resn CRO',
          'zoom 1EMA and resn CRO, 4',
        ],
      },
    ],
  },
  {
    id: 'antibody',
    title: 'An antibody holding its antigen',
    about: 'A Fab fragment bound to lysozyme: how six loops make a surface that fits one protein.',
    entries: ['1FDL'],
    steps: [
      {
        title: 'Heavy chain, light chain, antigen',
        text: 'An antibody is shaped like a Y, and this is one of its two arms, called a Fab. It is made of a light chain and the first half of a heavy chain. At its tip it holds its antigen, the lysozyme from egg white, in green.',
        shows: ['1FDL'],
        commands: [
          'as cartoon, 1FDL and polymer',
          'color #4a9ff0, 1FDL and chain L',
          'color #e5484d, 1FDL and chain H',
          'color #3dd68c, 1FDL and chain Y',
          'orient 1FDL and polymer',
        ],
      },
      {
        title: 'Variable at the tip, constant behind it',
        text: 'Both chains fold into two domains, and all four are the same kind of sandwich of two β-sheets: the immunoglobulin fold. The two in grey are constant, the same in every antibody of this class. The two in colour are variable. They differ from one antibody to the next, and they are the ones that touch the antigen.',
        shows: ['1FDL'],
        commands: [
          'as cartoon, 1FDL and polymer',
          'color grey60, 1FDL and chain H+L',
          'color #4a9ff0, 1FDL and chain L and resi 1-107',
          'color #e5484d, 1FDL and chain H and resi 1-116',
          'color #3dd68c, 1FDL and chain Y',
          'orient 1FDL and polymer',
        ],
      },
      {
        title: 'Six loops do the work',
        text: 'Most of the variation is in three loops of each variable domain, in yellow: the complementarity-determining regions, or CDRs. They stick out at the tip, next to each other, and make nearly all of the contacts. Everything else is a frame that holds them in place, so millions of antibodies can share one fold and still bind different things.',
        shows: ['1FDL'],
        commands: [
          'as cartoon, 1FDL and polymer',
          'color grey60, 1FDL and chain H+L',
          'color #3dd68c, 1FDL and chain Y',
          'color yellow, 1FDL and chain L and resi 24-34+50-56+89-97',
          'color yellow, 1FDL and chain H and resi 31-35+50-65+98-105',
          'orient 1FDL and (chain Y or (chain L and resi 1-107) or (chain H and resi 1-116))',
        ],
      },
      {
        title: 'What the interface is made of',
        text: 'Two broad, fairly flat surfaces fit against each other, bumps into hollows. Hydrogen bonds and greasy contacts are spread over all of it. None is strong, but there are many, and together they hold tightly. Glutamine 121 is in the middle. Turkey lysozyme has a histidine there, and this antibody binds it far less well: one side chain can be enough.',
        shows: ['1FDL'],
        commands: [
          'as cartoon, 1FDL and polymer',
          'set cartoon_transparency, 0.75, 1FDL',
          'color grey60, 1FDL and chain H+L',
          'color #3dd68c, 1FDL and chain Y',
          'show sticks, 1FDL and byres (((1FDL and chain H+L) within 4 of (1FDL and chain Y)) or ((1FDL and chain Y) within 4 of (1FDL and chain H+L)))',
          `interactions 1FDL and chain Y, 1FDL and chain H+L, hbond hydrophobic, ${TOUR_BONDS}`,
          'label 1FDL and chain Y and resi 121 and name CA, resn+resi',
          //  From the side, with the antibody and the antigen left and right.
          'orient 1FDL and polymer',
          'zoom 1FDL and byres (((1FDL and chain H+L) within 4 of (1FDL and chain Y)) or ((1FDL and chain Y) within 4 of (1FDL and chain H+L)))',
        ],
      },
    ],
  },
  {
    id: 'channel',
    title: 'A potassium channel’s selectivity filter',
    about: 'How a hole in a membrane lets potassium through and keeps out sodium, a smaller ion.',
    entries: ['1BL8'],
    steps: [
      {
        title: 'Four subunits around a pore',
        text: 'KcsA, from a soil bacterium, was the first potassium channel whose structure was solved. Four identical chains stand around a pore, like the poles of a tent. Each has two long helices that cross the membrane, and a short one that points into the middle. The purple spheres are potassium ions.',
        shows: ['1BL8'],
        commands: [
          'as cartoon, 1BL8 and polymer',
          'util.cbc 1BL8',
          'show spheres, 1BL8 and resn K',
          'color purple, 1BL8 and resn K',
          'orient 1BL8 and polymer',
          'turn z, -90',
        ],
      },
      {
        title: 'A narrow filter and a wide cavity',
        text: 'Two of the four chains are hidden here, so you can look into the pore from the side. The outside of the cell is where the narrow stretch is: the selectivity filter, in yellow, which does the choosing. Behind it the pore opens into a cavity full of water, halfway through the membrane, and at the far end the long helices cross and close the gate.',
        shows: ['1BL8'],
        commands: [
          'as cartoon, 1BL8 and polymer and chain A+C',
          'color grey60, 1BL8 and polymer',
          'color yellow, 1BL8 and polymer and resi 75-79',
          'show spheres, 1BL8 and resn K',
          'color purple, 1BL8 and resn K',
          'orient 1BL8 and polymer and chain A+C',
        ],
      },
      {
        title: 'TVGYG, the signature sequence',
        text: 'The filter is five residues: threonine, valine, glycine, tyrosine, glycine. Nearly the same five are found in potassium channels from bacteria to people. The side chains point away from the pore. What lines it are the backbone’s own C=O groups, with the oxygens, in red, turned inwards.',
        shows: ['1BL8'],
        commands: [
          'show sticks, 1BL8 and polymer and chain A+C and resi 75-79',
          'color by element, 1BL8 and polymer and resi 75-79',
          'show spheres, 1BL8 and resn K',
          'set sphere_scale, 0.4, 1BL8',
          'color purple, 1BL8 and resn K',
          'orient 1BL8 and polymer and chain A+C and resi 75-79',
        ],
      },
      {
        title: 'Oxygens that stand in for water',
        text: 'In water, a potassium ion has oxygens of water all around it. The rings of oxygens in the filter are spaced so that they can take the place of those, so stepping in costs it almost nothing. Sodium is smaller. In the usual explanation, it can’t touch enough of the oxygens at once to make up for the water it would lose, so it stays outside.',
        shows: ['1BL8'],
        commands: [
          'show sticks, 1BL8 and polymer and resi 75-79 and backbone',
          'color by element, 1BL8 and polymer and resi 75-79',
          'show spheres, 1BL8 and resn K',
          'set sphere_scale, 0.4, 1BL8',
          'color purple, 1BL8 and resn K',
          `distance ${TOUR_BONDS}, 1BL8 and resn K and resi 401+402, 1BL8 and polymer and resi 75-78 and name O, 3.6, label=off`,
          'orient 1BL8 and polymer and resi 75-79 and backbone',
          'turn z, 90',
        ],
      },
    ],
  },
  {
    id: 'insulin',
    title: 'Insulin: two chains, three disulfides, six molecules',
    about: 'A small hormone that disulfide bonds hold together and zinc packs into sixes.',
    entries: ['4INS'],
    steps: [
      {
        title: 'Two short chains',
        text: 'Insulin tells cells to take up glucose. It is made as one long chain, and the middle is then cut out. That leaves an A chain of 21 residues and a B chain of 30. This is pig insulin, which differs from yours in a single residue and was used to treat diabetes for decades.',
        shows: ['4INS'],
        commands: [
          'set assembly, off, 4INS',
          'as cartoon, 4INS and polymer and chain A+B',
          'color #e5484d, 4INS and chain A',
          'color grey70, 4INS and chain B',
          'orient 4INS and polymer and chain A+B',
        ],
      },
      {
        title: 'Three disulfide bonds',
        text: 'With only 51 residues, there isn’t much of a core to hold the shape. Three disulfide bonds do it instead, in yellow: two between the chains and one within the A chain. They form while insulin is still one chain, which is what brings the right cysteines together.',
        shows: ['4INS'],
        commands: [
          'set assembly, off, 4INS',
          'as cartoon, 4INS and polymer and chain A+B',
          'color grey50, 4INS',
          'show sticks, 4INS and chain A+B and resn CYS',
          'color yellow, 4INS and chain A+B and resn CYS',
          'orient 4INS and polymer and chain A+B',
        ],
      },
      {
        title: 'Six molecules around two zincs',
        text: 'The pancreas stores insulin in sixes, packed around two zinc ions. The crystal file lists only a third of this, and the rest follows from the symmetry of the crystal. Look down the middle: the zincs lie on the axis, one behind the other. Only a single molecule can bind to the receptor, so a hexamer has to fall apart before it works.',
        shows: ['4INS'],
        commands: [
          'set assembly, 3, 4INS',
          'as cartoon, 4INS and polymer',
          'util.cbc 4INS',
          'show spheres, 4INS and resn ZN',
          'color white, 4INS and resn ZN',
          'orient 4INS and polymer',
        ],
      },
      {
        title: 'The zinc site',
        text: 'Each zinc is held by histidine 10 of three B chains, one from each side of a triangle. Medicine makes use of this. Insulin for mealtimes is altered so that its molecules part quickly, and long-acting insulin so that they stay together and let go slowly.',
        shows: ['4INS'],
        commands: [
          'set assembly, 3, 4INS',
          'as cartoon, 4INS and polymer',
          'color grey40, 4INS and polymer',
          'show sticks, 4INS and chain B and resi 10',
          'color by element, 4INS and chain B and resi 10',
          'show spheres, 4INS and chain B and resn ZN',
          'set sphere_scale, 0.4, 4INS',
          'color white, 4INS and resn ZN',
          `interactions 4INS and chain B and resn ZN, 4INS and chain B and resi 10, metal, ${TOUR_BONDS}`,
          'orient 4INS and chain B and (resi 10 or resn ZN)',
        ],
      },
    ],
  },
  {
    id: 'collagen',
    title: 'Collagen’s triple helix',
    about: 'Why every third residue has to be glycine, and what happens when one of them is not.',
    entries: ['1CAG'],
    steps: [
      {
        title: 'Three chains wound around each other',
        text: 'Collagen is the most abundant protein in your body: skin, tendon and bone are built on it. Three chains, each a stretched left-handed helix, wind together into a right-handed rope. This is a short piece of 30 residues a chain, made to show how. Real ones have about a thousand.',
        shows: ['1CAG'],
        commands: ['show sticks, 1CAG and polymer', 'util.cbc 1CAG', 'orient 1CAG and polymer'],
      },
      {
        title: 'Glycine at every third place',
        text: 'The sequence repeats in threes, here proline, hydroxyproline, glycine. The glycines are red. They run up the middle of the rope, where the three chains are so close that there is room only for a hydrogen, and glycine is the only amino acid whose side chain is no more than that.',
        shows: ['1CAG'],
        commands: [
          'show sticks, 1CAG and polymer',
          'show spheres, 1CAG and polymer and resn GLY',
          'color grey50, 1CAG',
          'color #e5484d, 1CAG and polymer and resn GLY',
          'orient 1CAG and polymer',
        ],
      },
      {
        title: 'One hydrogen bond in every three residues',
        text: 'The N−H of each glycine reaches across to a C=O of the next chain. The prolines have no N−H to give, so this is the only direct bond between the backbones for every three residues. One by one they are weak, but along a thousand residues they add up.',
        shows: ['1CAG'],
        commands: [
          'show sticks, 1CAG and polymer and backbone',
          'util.cbc 1CAG',
          `interactions 1CAG and polymer and backbone, 1CAG and polymer and backbone, hbond, ${TOUR_BONDS}`,
          'orient 1CAG and polymer',
          'zoom 1CAG and polymer and resi 4-10+34-40+64-70',
        ],
      },
      {
        title: 'One glycine changed',
        text: 'In the middle of each chain of this piece, one glycine has been replaced by alanine, in yellow. That is just one extra CH₃ per chain, but it doesn’t fit. The rope bulges, the direct hydrogen bonds are lost, and water molecules, in blue, slip in between. Changes like this one cause brittle bone disease.',
        shows: ['1CAG'],
        commands: [
          'show sticks, 1CAG and polymer',
          'color grey50, 1CAG',
          'show spheres, 1CAG and polymer and resn ALA',
          'color yellow, 1CAG and polymer and resn ALA',
          'show nb_spheres, 1CAG and solvent within 4 of (1CAG and resn ALA)',
          'color #4a9ff0, 1CAG and solvent',
          'orient 1CAG and polymer',
          'zoom 1CAG and polymer and resn ALA, 6',
        ],
      },
      {
        title: 'Why you need vitamin C',
        text: 'Hydroxyproline, in green, isn’t one of the 20 amino acids that genes spell out. An enzyme adds the −OH to proline once the chain is made, and it needs vitamin C to keep working. Without those groups the triple helix comes apart at body temperature. Gums bleed and wounds won’t heal: that is scurvy.',
        shows: ['1CAG'],
        commands: [
          'show sticks, 1CAG and polymer',
          'color grey50, 1CAG',
          'color #3dd68c, 1CAG and polymer and resn HYP',
          'orient 1CAG and polymer',
        ],
      },
    ],
  },
  {
    id: 'atp-synthase',
    title: 'ATP synthase: a rotary motor',
    about: 'The F₁ head, where three sites take turns making ATP as a shaft turns between them.',
    entries: ['1BMF'],
    steps: [
      {
        title: 'Six subunits and a shaft',
        text: 'ATP synthase makes nearly all of your ATP. This is F₁, the part that sticks out from the inner membrane of mitochondria. Three α subunits, in grey, and three β subunits, in blue, alternate around a ring like the segments of an orange. The γ subunit, in red, runs up the middle.',
        shows: ['1BMF'],
        commands: [
          'as cartoon, 1BMF and polymer',
          'color grey60, 1BMF and polymer and chain A+B+C',
          'color #4a9ff0, 1BMF and polymer and chain D+E+F',
          'color #e5484d, 1BMF and polymer and chain G',
          'orient 1BMF and polymer',
        ],
      },
      {
        title: 'The shaft is not symmetrical',
        text: 'Most of the ring is hidden here, so that you can see γ between one α and one β. It is a long, slightly bent pair of helices wound around each other. In the cell, protons that flow through the membrane part turn it. Because it is lopsided, it pushes on each of the three β subunits in a different way.',
        shows: ['1BMF'],
        commands: [
          'as cartoon, 1BMF and polymer and chain C+E+G',
          'color grey60, 1BMF and polymer and chain C',
          'color #4a9ff0, 1BMF and polymer and chain E',
          'color #e5484d, 1BMF and polymer and chain G',
          'orient 1BMF and polymer and chain C+E+G',
        ],
      },
      {
        title: 'Three sites, three states',
        text: 'These are the three β subunits, which have the same sequence. In this crystal one holds an ATP look-alike, in yellow, one holds ADP, in green, and the third, in red, is empty and has swung open. Each site goes through all three in turn: it takes up ADP and phosphate, closes to make ATP, and opens to let it go.',
        shows: ['1BMF'],
        commands: [
          'as cartoon, 1BMF and polymer and chain D+E+F',
          'color grey50, 1BMF and polymer',
          'color #e5484d, 1BMF and polymer and chain E',
          'show spheres, 1BMF and chain D+F and resn ADP+ANP',
          'color yellow, 1BMF and chain F and resn ANP',
          'color #3dd68c, 1BMF and chain D and resn ADP',
          'orient 1BMF and polymer and chain D+E+F',
        ],
      },
      {
        title: 'What the energy is spent on',
        text: 'This is the site with the ATP look-alike, which has a nitrogen where ATP has an oxygen so that it can’t be split. In a site closed this tightly, turning ADP and phosphate into ATP costs almost nothing. What costs energy is letting the ATP go, and that is what the turning shaft pays for: three ATP for each full turn.',
        shows: ['1BMF'],
        commands: [
          'as cartoon, 1BMF and polymer and chain C+F',
          'set cartoon_transparency, 0.7, 1BMF',
          'color grey50, 1BMF and polymer',
          'show sticks, 1BMF and chain F and resn ANP',
          'show sticks, 1BMF and byres ((1BMF and polymer) within 4 of (1BMF and chain F and resn ANP))',
          'color by element, 1BMF and (chain F and resn ANP) or 1BMF and byres ((1BMF and polymer) within 4 of (1BMF and chain F and resn ANP))',
          'show spheres, 1BMF and chain F and resn MG',
          'set sphere_scale, 0.4, 1BMF',
          `interactions 1BMF and chain F and resn ANP, 1BMF and polymer, hbond salt_bridge, ${TOUR_BONDS}`,
          'orient 1BMF and chain F and resn ANP',
        ],
      },
    ],
  },
];

export const tours = (): readonly Tour[] => TOURS;

export function tour(id: string): Tour | null {
  return TOURS.find((one) => one.id === id.toLowerCase()) ?? null;
}

/** The tour that is about an entry, if Heme ships one. */
export function tourAbout(pdb: string): Tour | null {
  const wanted = pdb.toUpperCase();
  return TOURS.find((one) => one.entries.includes(wanted)) ?? null;
}

/**
 * Everything to run for a step. It starts from a clean scene, so that a step looks the same
 * whether someone comes from the one before, goes back, or has changed things by hand.
 * `names` are the measurements and interactions that exist now.
 */
export function stepCommands(step: TourStep, names: readonly string[] = []): string[] {
  return [
    'unfocus',
    ...(names.some((name) => name.toLowerCase() === TOUR_BONDS) ? [`delete ${TOUR_BONDS}`] : []),
    'disable all',
    `enable ${step.shows.join(' ')}`,
    ...step.shows.flatMap((name) => [
      `hide everything, ${name}`,
      `label ${name}`,
      `set transparency, 0, ${name}`,
      `set cartoon_transparency, 0, ${name}`,
      `set sphere_scale, 1, ${name}`,
    ]),
    // `orient` picks the side that is nearer, which then doesn’t depend on where someone was.
    'reset',
    ...step.commands,
  ];
}
