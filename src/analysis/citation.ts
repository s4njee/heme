import type { Citation, ObjectSummary, Origin } from '../engine';

/** More authors than this are cut short. */
const MOST_AUTHORS = 10;

const MOLSTAR: Citation = {
  authors: [
    'Sehnal, D.',
    'Bittrich, S.',
    'Deshpande, M.',
    'Svobodová, R.',
    'Berka, K.',
    'Bazgier, V.',
    'Velankar, S.',
    'Burley, S.K.',
    'Koča, J.',
    'Rose, A.S.',
  ],
  title:
    'Mol* Viewer: modern web app for 3D visualization and analysis of large biomolecular structures',
  journal: 'Nucleic Acids Res.',
  year: 2021,
  volume: '49',
  pages: 'W431–W437',
  doi: '10.1093/nar/gkab314',
  pubmed: '',
};

const ALPHAFOLD: readonly Citation[] = [
  {
    authors: ['Jumper, J.', 'Evans, R.', 'Pritzel, A.', 'et al.'],
    title: 'Highly accurate protein structure prediction with AlphaFold',
    journal: 'Nature',
    year: 2021,
    volume: '596',
    pages: '583–589',
    doi: '10.1038/s41586-021-03819-2',
    pubmed: '',
  },
  {
    authors: ['Varadi, M.', 'Bertoni, D.', 'Magana, P.', 'et al.'],
    title:
      'AlphaFold Protein Structure Database in 2024: providing structure coverage for over 214 million protein sequences',
    journal: 'Nucleic Acids Res.',
    year: 2024,
    volume: '52',
    pages: 'D368–D375',
    doi: '10.1093/nar/gkad1011',
    pubmed: '',
  },
];

/** `Fermi, G., Perutz, M.F. (1984) Title. Journal 175, 159–174. https://doi.org/…` */
export function formatCitation(citation: Citation): string {
  const { authors, title, journal, year, volume, pages, doi, pubmed } = citation;
  const names =
    authors.length > MOST_AUTHORS ? [...authors.slice(0, MOST_AUTHORS), 'et al.'] : authors;
  const where = [[journal, volume].filter(Boolean).join(' '), pages].filter(Boolean).join(', ');
  const link = doi
    ? `https://doi.org/${doi}`
    : pubmed && `https://pubmed.ncbi.nlm.nih.gov/${pubmed}`;
  return [
    [names.join(', '), year && `(${year})`].filter(Boolean).join(' '),
    /[.?!]$/.test(title) ? title : `${title}.`,
    where && `${where.replace(/\.$/, '')}.`,
    link,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What each entry in the PDB has besides its article, and where that leads. */
export function linkToEntry(pdb: string): string {
  return pdb.length === 4
    ? `https://doi.org/10.2210/pdb${pdb.toLowerCase()}/pdb`
    : `https://www.rcsb.org/structure/${pdb}`;
}

/** What to cite in a text with a figure of these, each as one line. */
export function citationsOf(
  structures: readonly { object: Pick<ObjectSummary, 'name' | 'predicted'>; origin: Origin }[],
): readonly string[] {
  const lines = structures.flatMap(({ object, origin }) => {
    if (object.predicted) return ALPHAFOLD.map(formatCitation);
    const { pdb, citation } = origin;
    if (!pdb && !citation) return [`${object.name}: its file doesn’t say where it is from.`];
    const article = citation
      ? formatCitation(citation)
      : `${pdb}: no article has been published about it, as far as its file says.`;
    return pdb ? [article, `PDB entry ${pdb}. ${linkToEntry(pdb)}`] : [article];
  });
  return [...new Set(lines), `Heme draws with Mol*: ${formatCitation(MOLSTAR)}`];
}
