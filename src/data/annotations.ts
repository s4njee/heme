import { DownloadError } from './download';

/**
 * What UniProt knows about a protein beyond its sequence: the places that do the work, and the
 * changes that are known (E13-S9). The structure's own file says how its chains line up with the
 * UniProt sequence, so a feature's numbers can be turned into residues.
 */

/** The kinds Heme shows, in the order a panel lists them. */
export const ANNOTATION_KINDS = [
  'active_site',
  'binding_site',
  'site',
  'domain',
  'motif',
  'modification',
  'disulfide',
  'variant',
  'mutagenesis',
] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export const ANNOTATION_NAMES: Readonly<Record<AnnotationKind, string>> = {
  active_site: 'Active sites',
  binding_site: 'Binding sites',
  site: 'Other noted sites',
  domain: 'Domains and regions',
  motif: 'Motifs',
  modification: 'Modifications',
  disulfide: 'Disulfide bonds',
  variant: 'Natural variants',
  mutagenesis: 'Mutations that were tried',
};

export interface Annotation {
  readonly kind: AnnotationKind;
  /** A short label, such as “Proton acceptor” or “Immunoglobulin V-set”. */
  readonly label: string;
  /** The whole description, where there is more to say. */
  readonly description: string;
  /**
   * In UniProt's own numbering of the sequence. A disulfide bond joins just these two residues;
   * anything else covers all that lies between them.
   */
  readonly from: number;
  readonly to: number;
  /** What the feature is about, such as the ligand of a binding site. */
  readonly ligand: string;
}

/** Everything Heme asked UniProt about one accession. */
export interface UniprotEntry {
  readonly accession: string;
  readonly name: string;
  readonly protein: string;
  /** The first paragraph of what the protein does. */
  readonly about: string;
  readonly annotations: readonly Annotation[];
}

const FIELDS = [
  'accession',
  'id',
  'protein_name',
  'cc_function',
  'ft_act_site',
  'ft_binding',
  'ft_site',
  'ft_domain',
  'ft_region',
  'ft_motif',
  'ft_dna_bind',
  'ft_zn_fing',
  'ft_mod_res',
  'ft_carbohyd',
  'ft_lipid',
  'ft_disulfid',
  'ft_variant',
  'ft_mutagen',
].join(',');

/** UniProt's own names for the features, and what Heme calls them. */
const KINDS: Readonly<Record<string, AnnotationKind>> = {
  'Active site': 'active_site',
  'Binding site': 'binding_site',
  Site: 'site',
  Domain: 'domain',
  Region: 'domain',
  'DNA binding': 'domain',
  'Zinc finger': 'domain',
  'Short sequence motif': 'motif',
  'Modified residue': 'modification',
  Glycosylation: 'modification',
  Lipidation: 'modification',
  'Disulfide bond': 'disulfide',
  'Natural variant': 'variant',
  Mutagenesis: 'mutagenesis',
};

interface Feature {
  type: string;
  description?: string | null;
  location: { start: { value: number | null }; end: { value: number | null } };
  ligand?: { name?: string | null } | null;
  featureId?: string | null;
}

interface Answer {
  primaryAccession?: string;
  uniProtkbId?: string;
  proteinDescription?: {
    recommendedName?: { fullName?: { value?: string } };
    submissionNames?: { fullName?: { value?: string } }[];
  };
  comments?: { commentType?: string; texts?: { value?: string }[] }[];
  features?: Feature[];
}

/** What UniProt says about an accession such as P69905. Everything it sends is public. */
export async function fetchUniprot(accession: string): Promise<UniprotEntry> {
  const url = `https://rest.uniprot.org/uniprotkb/${encodeURIComponent(accession)}.json?fields=${FIELDS}`;
  let answer: Answer;
  try {
    const response = await fetch(url);
    if (response.status === 404) {
      throw new DownloadError(`UniProt has no entry “${accession}”.`);
    }
    if (!response.ok) throw new Error(`UniProt answered with status ${response.status}`);
    answer = (await response.json()) as Answer;
  } catch (cause) {
    if (cause instanceof DownloadError) throw cause;
    throw new DownloadError(`Couldn’t reach UniProt to look up “${accession}”.`, { cause });
  }
  const description = answer.proteinDescription;
  const about = answer.comments?.find(({ commentType }) => commentType === 'FUNCTION');
  return {
    accession: answer.primaryAccession ?? accession,
    name: answer.uniProtkbId ?? '',
    protein:
      description?.recommendedName?.fullName?.value ??
      description?.submissionNames?.[0]?.fullName?.value ??
      '',
    about: about?.texts?.[0]?.value ?? '',
    annotations: (answer.features ?? []).flatMap(annotationOf),
  };
}

function annotationOf(feature: Feature): Annotation[] {
  const kind = KINDS[feature.type];
  const from = feature.location.start.value;
  const to = feature.location.end.value;
  if (!kind || from === null || to === null) return [];
  const text = (feature.description ?? '').trim();
  const ligand = feature.ligand?.name ?? '';
  return [
    {
      kind,
      label: shortLabel(kind, text, ligand, feature.featureId ?? ''),
      description: text,
      from,
      to,
      ligand,
    },
  ];
}

function shortLabel(kind: AnnotationKind, text: string, ligand: string, id: string): string {
  if (kind === 'binding_site') return ligand ? `Binds ${ligand}` : 'Binding site';
  if (kind === 'disulfide') return 'Disulfide bond';
  if (text) return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return id || ANNOTATION_NAMES[kind].replace(/s$/, '');
}
