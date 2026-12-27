import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import type { Model } from 'molstar/lib/mol-model/structure';
import type { Citation, Origin } from '../../types';
import { sentenceCase } from '../../../util/text';
import { isPredicted } from './residues';

const PDB = /^(?:[1-9][a-z0-9]{3}|pdb_[a-z0-9]{8})$/i;
const NOWHERE: Origin = { pdb: '', citation: null };

export function originOf(model: Model): Origin {
  if (!MmcifFormat.is(model.sourceData)) return NOWHERE;
  const { entry, citation, citation_author } = model.sourceData.data.db;
  const id = entry._rowCount > 0 ? entry.id.value(0) : '';
  const pdb = PDB.test(id) && !isPredicted(model) ? id.toUpperCase() : '';
  const rows = Array.from({ length: citation._rowCount }, (_, row) => row);
  const row = rows.find((row) => citation.id.value(row) === 'primary') ?? -1;
  // Entries that were never published have a line that says so, with hardly anything in it.
  if (row < 0 || !citation.title.value(row)) return { pdb, citation: null };
  const authors: string[] = [];
  for (let i = 0; i < citation_author._rowCount; i++) {
    if (citation_author.citation_id.value(i) === 'primary') {
      authors.push(citation_author.name.value(i));
    }
  }
  const [first, last] = [citation.page_first.value(row), citation.page_last.value(row)];
  return {
    pdb,
    citation: {
      authors,
      title: sentenceCase(citation.title.value(row)).replace(/\.$/, ''),
      journal: citation.journal_abbrev.value(row),
      year: citation.year.value(row) || null,
      volume: citation.journal_volume.value(row),
      pages: last && last !== first ? `${first}–${last}` : first,
      doi: citation.pdbx_database_id_DOI.value(row).toLowerCase(),
      pubmed: String(citation.pdbx_database_id_PubMed.value(row) || ''),
    },
  };
}

/** The same from the HEADER and JRNL records of a PDB file, which Mol* leaves out. */
export function originOfPdb(text: string): Origin {
  const start = text.slice(0, 200_000);
  const id = /^HEADER.{56}(\w{4})/m.exec(start)?.[1] ?? '';
  const record = (name: string, from: number, to: number) =>
    Array.from(start.matchAll(new RegExp(`^JRNL {8}${name}.*$`, 'gm')), ([line]) =>
      line.slice(from, to).trim(),
    );
  const title = record('TITL', 19, 79).join(' ');
  const reference = start.match(/^JRNL {8}REF .*$/gm) ?? [];
  const field = (from: number, to: number) => reference[0]?.slice(from, to).trim() ?? '';
  const journal = record('REF ', 19, 47).join(' ').trim();
  const citation: Citation | null =
    title && !/^TO BE PUBLISHED/i.test(journal)
      ? {
          authors: record('AUTH', 19, 79).join('').split(',').filter(Boolean).map(nameOf),
          title: sentenceCase(title).replace(/\.$/, ''),
          journal: journal.replace(/\b([A-Z])([A-Z]+)\b/g, (_, a, b) => a + b.toLowerCase()),
          year: Number(field(62, 66)) || null,
          volume: field(51, 55),
          pages: field(56, 61),
          doi: record('DOI ', 19, 79).join('').toLowerCase(),
          pubmed: record('PMID', 19, 79).join(''),
        }
      : null;
  return { pdb: PDB.test(id) ? id.toUpperCase() : '', citation };
}

/** `G.FERMI` is `Fermi, G.` elsewhere. */
function nameOf(text: string): string {
  const [, initials = '', name = ''] = /^((?:[A-Z]{1,2}\.-?)*)(.*)$/.exec(text.trim()) ?? [];
  const written = name
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
  return initials ? `${written}, ${initials}` : written;
}
