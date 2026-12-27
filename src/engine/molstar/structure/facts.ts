import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import {
  type ElementIndex,
  type Model,
  type Structure,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { Confidence, EntitySummary, MoleculeType, UniprotAlignment } from '../../types';
import { sentenceCase } from '../../../util/text';
import { value } from '../../../selection/pick';
import { locationOf } from './residue-list';

/** What the file says about its entry, beyond what the object summary already has (E13-S1). */
export interface EntryDetails {
  readonly keywords: string;
  readonly rWork: number | null;
  readonly rFree: number | null;
  readonly deposited: string;
  readonly released: string;
  readonly entities: readonly EntitySummary[];
  readonly organisms: readonly string[];
  readonly alignments: readonly UniprotAlignment[];
}

const NOTHING: EntryDetails = {
  keywords: '',
  rWork: null,
  rFree: null,
  deposited: '',
  released: '',
  entities: [],
  organisms: [],
  alignments: [],
};

export function entryOf(model: Model): EntryDetails {
  if (!MmcifFormat.is(model.sourceData)) return NOTHING;
  const { db } = model.sourceData.data;
  const { categories } = model.sourceData.data.frame;
  const number = (category: string, field: string) => {
    const found = categories[category]?.getField(field);
    return found && found.rowCount > 0 && found.valueKind(0) === 0 ? found.float(0) : null;
  };
  const entities = entitiesOf(model);
  return {
    keywords: sentenceCase(
      db.struct_keywords._rowCount > 0 ? db.struct_keywords.pdbx_keywords.value(0) : '',
    ),
    rWork: number('refine', 'ls_R_factor_R_work') ?? number('refine', 'ls_R_factor_obs'),
    rFree: number('refine', 'ls_R_factor_R_free'),
    deposited:
      db.pdbx_database_status._rowCount > 0
        ? db.pdbx_database_status.recvd_initial_deposition_date.value(0)
        : '',
    released: firstRevision(model),
    entities,
    organisms: [...new Set(entities.map(({ organism }) => organism).filter(Boolean))],
    alignments: alignmentsOf(model),
  };
}

/** The oldest date in the revision history, which is when the entry became public. */
function firstRevision(model: Model): string {
  if (!MmcifFormat.is(model.sourceData)) return '';
  const history = model.sourceData.data.frame.categories.pdbx_audit_revision_history;
  const dates = history?.getField('revision_date');
  if (!dates) return '';
  const all = Array.from({ length: dates.rowCount }, (_, row) => dates.str(row)).filter(Boolean);
  return all.sort()[0] ?? '';
}

/** Entities as the file lists them, with what is in the structure counted. */
function entitiesOf(model: Model): EntitySummary[] {
  if (!MmcifFormat.is(model.sourceData)) return [];
  const { db } = model.sourceData.data;
  const { entity, entity_poly, pdbx_entity_nonpoly } = db;
  const { chains, atoms, residueAtomSegments, chainAtomSegments, index } = model.atomicHierarchy;

  /** For each entity: the author chains it is in, and the atoms of its first copy. */
  const seen = new Map<string, { chains: string[]; atoms: number; residues: number }>();
  for (let chain = 0; chain < chains._rowCount; chain++) {
    const entityIndex = index.getEntityFromChain(chain as never);
    const id = entity.id.value(entityIndex);
    let own = seen.get(id);
    if (!own) seen.set(id, (own = { chains: [], atoms: 0, residues: 0 }));
    const name = chains.auth_asym_id.value(chain);
    if (!own.chains.includes(name)) own.chains.push(name);
    if (own.atoms === 0) {
      const [from, to] = [chainAtomSegments.offsets[chain]!, chainAtomSegments.offsets[chain + 1]!];
      own.atoms = to - from;
      own.residues = residueAtomSegments.index[to - 1]! - residueAtomSegments.index[from]! + 1;
    }
  }

  const polymerTypes = new Map<string, string>();
  for (let row = 0; row < entity_poly._rowCount; row++) {
    polymerTypes.set(entity_poly.entity_id.value(row), entity_poly.type.value(row));
  }
  const components = new Map<string, string>();
  for (let row = 0; row < pdbx_entity_nonpoly._rowCount; row++) {
    components.set(
      pdbx_entity_nonpoly.entity_id.value(row),
      pdbx_entity_nonpoly.comp_id.value(row),
    );
  }
  const organisms = organismsOf(model);

  const found: EntitySummary[] = [];
  for (let row = 0; row < entity._rowCount; row++) {
    const id = entity.id.value(row);
    const own = seen.get(id);
    if (!own) continue;
    const type = entity.type.value(row);
    const component =
      type === 'polymer' ? '' : (components.get(id) ?? componentIn(model, own, atoms));
    const kind = kindOf(
      type,
      polymerTypes.get(id) ?? '',
      own.atoms / Math.max(1, own.chains.length),
    );
    const chemical = component ? chemicalOf(model, component) : null;
    const copies = own.chains.length;
    found.push({
      kind,
      description: chemicalName(entity.pdbx_description.value(row).join(', ')),
      component,
      chemicalName: chemical?.name ?? '',
      formula: chemical?.formula ?? '',
      weight:
        kind === 'protein' || kind === 'dna' || kind === 'rna'
          ? entity.formula_weight.value(row)
          : (chemical?.weight ?? 0),
      chains: own.chains,
      copies: entity.pdbx_number_of_molecules.value(row) || copies,
      // Of one copy: a chain's residues, a ligand's one residue, or every water molecule.
      residues: kind === 'water' ? copies : own.residues,
      organism: organisms.get(id) ?? '',
      uniprot: accessionsOf(model, id),
      selection: component
        ? `resn ${value(component)}`
        : `chain ${own.chains.map(value).join('+')}`,
    });
  }
  return found;
}

/** The component of a non-polymer entity whose id the file doesn't list, such as in PDB files. */
function componentIn(
  model: Model,
  own: { chains: string[] },
  atoms: Model['atomicHierarchy']['atoms'],
): string {
  const { chains, chainAtomSegments } = model.atomicHierarchy;
  for (let chain = 0; chain < chains._rowCount; chain++) {
    if (chains.auth_asym_id.value(chain) !== own.chains[0]) continue;
    return atoms.auth_comp_id.value(chainAtomSegments.offsets[chain]! as ElementIndex);
  }
  return '';
}

function kindOf(type: string, polymer: string, atoms: number): MoleculeType {
  if (type === 'water') return 'water';
  if (type === 'branched') return 'carbohydrate';
  if (type !== 'polymer') return atoms <= 1 ? 'ion' : 'ligand';
  if (/ribonucleotide/.test(polymer)) return /deoxy/.test(polymer) ? 'dna' : 'rna';
  if (/saccharide/.test(polymer)) return 'carbohydrate';
  return 'protein';
}

/** By entity id: the scientific name of what it was taken from, or the host it was made in. */
function organismsOf(model: Model): Map<string, string> {
  const names = new Map<string, string>();
  if (!MmcifFormat.is(model.sourceData)) return names;
  const { entity_src_gen, entity_src_nat, pdbx_entity_src_syn } = model.sourceData.data.db;
  for (let row = 0; row < entity_src_nat._rowCount; row++) {
    const name = entity_src_nat.pdbx_organism_scientific.value(row);
    if (name) names.set(entity_src_nat.entity_id.value(row), name);
  }
  for (let row = 0; row < pdbx_entity_src_syn._rowCount; row++) {
    const name = pdbx_entity_src_syn.organism_scientific.value(row);
    if (name) names.set(pdbx_entity_src_syn.entity_id.value(row), name);
  }
  for (let row = 0; row < entity_src_gen._rowCount; row++) {
    const name = entity_src_gen.pdbx_gene_src_scientific_name.value(row);
    if (name) names.set(entity_src_gen.entity_id.value(row), name);
  }
  return names;
}

/** UniProt accessions of an entity, from the references that the file lists. */
function accessionsOf(model: Model, entity: string): string[] {
  const rows = referencesOf(model);
  return [
    ...new Set(rows.filter((one) => one.entity === entity).map(({ accession }) => accession)),
  ];
}

interface Reference {
  readonly id: string;
  readonly entity: string;
  readonly accession: string;
  readonly name: string;
}

/** `struct_ref` isn't in Mol*'s schema, so it is read from the file's own categories. */
function referencesOf(model: Model): Reference[] {
  if (!MmcifFormat.is(model.sourceData)) return [];
  const category = model.sourceData.data.frame.categories.struct_ref;
  if (!category) return [];
  const field = (name: string) => category.getField(name);
  const [id, db, entity, accession, code] = [
    'id',
    'db_name',
    'entity_id',
    'pdbx_db_accession',
    'db_code',
  ].map(field);
  const found: Reference[] = [];
  for (let row = 0; row < category.rowCount; row++) {
    if (db?.str(row).toUpperCase() !== 'UNP') continue;
    const value = accession?.str(row) ?? '';
    if (!value) continue;
    found.push({
      id: id?.str(row) ?? '',
      entity: entity?.str(row) ?? '',
      accession: value.toUpperCase(),
      name: code?.str(row).toUpperCase() ?? '',
    });
  }
  return found;
}

/** How each chain lines up with its UniProt sequence, for features that are numbered there. */
function alignmentsOf(model: Model): UniprotAlignment[] {
  if (!MmcifFormat.is(model.sourceData)) return [];
  const category = model.sourceData.data.frame.categories.struct_ref_seq;
  if (!category) return [];
  const references = new Map(referencesOf(model).map((one) => [one.id, one]));
  const field = (name: string) => category.getField(name);
  const [reference, chain, from, to, authorFrom] = [
    'ref_id',
    'pdbx_strand_id',
    'db_align_beg',
    'db_align_end',
    'pdbx_auth_seq_align_beg',
  ].map(field);
  const found: UniprotAlignment[] = [];
  for (let row = 0; row < category.rowCount; row++) {
    const known = references.get(reference?.str(row) ?? '');
    const start = from?.int(row) ?? 0;
    const first = authorFrom?.int(row) ?? 0;
    if (!known || !start) continue;
    found.push({
      chain: chain?.str(row) ?? '',
      accession: known.accession,
      name: known.name,
      from: start,
      to: to?.int(row) || start,
      authorFrom: first,
    });
  }
  return found;
}

/** The AlphaFold bands: very high above 90, confident above 70, low above 50 (E13-S2). */
export function confidenceOf(structure: Structure): Confidence | null {
  const values: number[] = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const { label_atom_id } = unit.model.atomicHierarchy.atoms;
    const { B_iso_or_equiv } = unit.model.atomicConformation;
    for (const element of unit.elements as ArrayLike<ElementIndex> as ElementIndex[]) {
      if (label_atom_id.value(element) === 'CA') values.push(B_iso_or_equiv.value(element));
    }
  }
  if (values.length === 0) return null;
  const share = (fits: (one: number) => boolean) => values.filter(fits).length / values.length;
  return {
    mean: values.reduce((sum, one) => sum + one, 0) / values.length,
    veryHigh: share((one) => one > 90),
    confident: share((one) => one > 70 && one <= 90),
    low: share((one) => one > 50 && one <= 70),
    veryLow: share((one) => one <= 50),
  };
}

/** What the file's chemical dictionary says about a component. */
export interface Chemical {
  readonly name: string;
  readonly synonyms: string;
  readonly formula: string;
  readonly weight: number;
  readonly type: string;
  readonly inchiKey: string;
  readonly smiles: string;
}

export function chemicalOf(model: Model, component: string): Chemical | null {
  if (!MmcifFormat.is(model.sourceData)) return null;
  const { chem_comp, pdbx_chem_comp_identifier } = model.sourceData.data.db;
  for (let row = 0; row < chem_comp._rowCount; row++) {
    if (chem_comp.id.value(row).toUpperCase() !== component.toUpperCase()) continue;
    const identifier = (wanted: RegExp) => {
      for (let i = 0; i < pdbx_chem_comp_identifier._rowCount; i++) {
        const same = pdbx_chem_comp_identifier.comp_id.value(i).toUpperCase();
        if (same !== component.toUpperCase()) continue;
        if (wanted.test(pdbx_chem_comp_identifier.type.value(i))) {
          return pdbx_chem_comp_identifier.identifier.value(i);
        }
      }
      return '';
    };
    return {
      name: chemicalName(chem_comp.name.value(row)),
      synonyms: chem_comp.pdbx_synonyms
        .value(row)
        .filter((one) => one && one !== '?')
        .map(chemicalName)
        .join(', '),
      formula: chem_comp.formula.value(row),
      weight: chem_comp.formula_weight.value(row),
      type: chem_comp.type.value(row),
      inchiKey: identifier(/inchikey/i),
      smiles: identifier(/smiles/i),
    };
  }
  return null;
}

/** Chemical names are written in capitals, where roman numerals and element symbols hide. */
export function chemicalName(name: string): string {
  return sentenceCase(name.trim())
    .replace(/\b(i{2,3}|i[vx]|vi{0,3}|xi{0,2})\b/g, (word) => word.toUpperCase())
    .replace(
      /\b(fe|zn|mg|mn|cu|ni|co|ca|na|cl|br|se|mo|cd|hg|pt|au|ag|li|si)\b/g,
      (word) => word.charAt(0).toUpperCase() + word.slice(1),
    );
}

/** What each residue takes part in, by chain, number and insertion code (E13-S3). */
export function sitesOf(model: Model): ReadonlyMap<string, readonly string[]> {
  const sites = new Map<string, string[]>();
  if (!MmcifFormat.is(model.sourceData)) return sites;
  const { struct_site, struct_site_gen } = model.sourceData.data.db;
  const details = new Map<string, string>();
  for (let row = 0; row < struct_site._rowCount; row++) {
    const text = struct_site.details.value(row).trim();
    // “BINDING SITE FOR RESIDUE HEM A 142” keeps the component and chain as they are written.
    if (text && text !== '?') {
      details.set(
        struct_site.id.value(row),
        sentenceCase(text).replace(
          /residue ([a-z0-9]{1,5}) ([a-z0-9]{1,3}) (\d+)/i,
          (_, comp: string, chain: string, number: string) =>
            `residue ${comp.toUpperCase()} ${chain.toUpperCase()} ${number}`,
        ),
      );
    }
  }
  for (let row = 0; row < struct_site_gen._rowCount; row++) {
    const about = details.get(struct_site_gen.site_id.value(row));
    if (!about) continue;
    const chain = struct_site_gen.auth_asym_id.value(row);
    const number = struct_site_gen.auth_seq_id.value(row);
    const code = struct_site_gen.pdbx_auth_ins_code.value(row);
    const key = `${chain}/${number}${code && code !== '?' ? code : ''}`;
    const own = sites.get(key);
    if (own) {
      if (!own.includes(about)) own.push(about);
    } else sites.set(key, [about]);
  }
  return sites;
}

/** The key that `sitesOf` uses for a residue. */
export const siteKey = (chain: string, number: string): string => `${chain}/${number}`;

/** How much of a residue is there: the mean occupancy over its atoms. */
export function occupancyOf(
  structure: Structure,
  unit: Unit.Atomic,
  atoms: readonly ElementIndex[],
) {
  const location = locationOf(structure, unit, atoms[0]!);
  let sum = 0;
  for (const atom of atoms) {
    location.element = atom;
    sum += Props.atom.occupancy(location);
  }
  return sum / atoms.length;
}
