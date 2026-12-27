import { to_mmCIF } from 'molstar/lib/mol-model/structure/export/mmcif';
import { StructureProperties as Props, Unit } from 'molstar/lib/mol-model/structure';
import { type AtomFormat, EngineError } from '../../types';
import { Atoms, copyOf, countCopies } from './atoms';

export interface Exported {
  readonly name: string;
  readonly atoms: Atoms;
}

/** The text of a file with these atoms, where they are now. */
export function exportAtoms(parts: readonly Exported[], format: AtomFormat): string {
  if (format === 'pdb') return toPdb(parts);
  return parts
    .map(({ name, atoms }) => String(to_mmCIF(name, Atoms.toStructure(atoms), false)))
    .join('\n');
}

/** More than this, and the columns run into each other. */
const MOST = { serial: 99_999, number: 9999 } as const;

/**
 * The columns that every program reads. The copies of an assembly are MODELs, as in the PDB's own
 * files of assemblies, because their chains have the same names.
 */
function toPdb(parts: readonly Exported[]): string {
  const lines = ['REMARK   Saved by Heme.'];
  const several = parts.some(({ atoms }) => countCopies(atoms.structure) > 1);
  let serial = 0;
  let model = 0;
  const next = () => {
    if (++serial > MOST.serial) throw tooLarge(`more than ${MOST.serial} atoms`);
    return String(serial).padStart(5);
  };
  for (const { atoms } of parts) {
    let [copy, chain, last] = [0, '', ''];
    const end = () => {
      if (last) lines.push(`TER   ${next()}      ${last}`);
      last = '';
    };
    Atoms.forEachLocation(atoms, (location) => {
      const { unit } = location;
      if (!Unit.isAtomic(unit)) return;
      const now = several ? copyOf(atoms.structure, unit) : 1;
      if (now !== copy) {
        end();
        if (several) {
          if (model > 0) lines.push('ENDMDL');
          lines.push(`MODEL     ${String(++model).padStart(4)}`);
        }
        copy = now;
      }
      const isPolymer = Props.entity.type(location) === 'polymer';
      const name = Props.chain.auth_asym_id(location);
      if (last && (!isPolymer || name !== chain)) end();
      if (name.length > 1) throw tooLarge(`chain names such as “${name}”`);
      const number = Props.residue.auth_seq_id(location);
      if (number > MOST.number || number < -999) throw tooLarge(`residue number ${number}`);
      chain = name;
      const residue = [
        Props.atom.auth_comp_id(location).slice(0, 3).padStart(3),
        ` ${name || ' '}`,
        String(number).padStart(4),
        Props.residue.pdbx_PDB_ins_code(location).padEnd(1),
      ].join('');
      const element = String(Props.atom.type_symbol(location)).toUpperCase();
      const fixed = (value: number, digits: number, width: number) =>
        value.toFixed(digits).padStart(width);
      lines.push(
        [
          Props.residue.group_PDB(location) === 'HETATM' ? 'HETATM' : 'ATOM  ',
          next(),
          ' ',
          atomName(Props.atom.auth_atom_id(location), element),
          Props.atom.label_alt_id(location).padEnd(1),
          residue,
          '   ',
          fixed(Props.atom.x(location), 3, 8),
          fixed(Props.atom.y(location), 3, 8),
          fixed(Props.atom.z(location), 3, 8),
          fixed(Props.atom.occupancy(location), 2, 6),
          fixed(Math.min(Props.atom.B_iso_or_equiv(location), 999.99), 2, 6),
          '          ',
          element.padStart(2),
          charge(Props.atom.pdbx_formal_charge(location)),
        ].join(''),
      );
      if (isPolymer) last = residue;
    });
    end();
  }
  if (several) lines.push('ENDMDL');
  return `${[...lines, 'END'].join('\n')}\n`;
}

/** The element's letters end in column 14, unless the name needs all four. */
function atomName(name: string, element: string): string {
  const shifted = element.length === 1 && name.length < 4 ? ` ${name}` : name;
  return shifted.slice(0, 4).padEnd(4);
}

const charge = (value: number) => (value ? `${Math.abs(value)}${value > 0 ? '+' : '-'}` : '  ');

function tooLarge(what: string): EngineError {
  return new EngineError(
    'cannot-export',
    `The PDB format has no room for ${what}. Save it as .cif instead.`,
  );
}
