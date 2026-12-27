import {
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { isMetal } from 'molstar/lib/mol-model/structure/model/properties/atomic/types';
import type {
  ClassName,
  Comparison,
  Level,
  Pattern,
  Property,
  Quantity,
  Selection,
} from '../../../selection/ast';
import { parseSelection } from '../../../selection/parser';
import { matcher } from '../../../selection/patterns';
import { AtomSpace, type Block, type Mask } from './atom-space';
import { Atoms, copyOf } from './atoms';
import { within } from './proximity';
import { isPolymer, isPolymerNucleic, isPolymerProtein, secondaryStructure } from './residues';

/** An object as selections see it. */
export interface Selectable {
  readonly name: string;
  readonly structure: Structure;
  readonly enabled: boolean;
  readonly states: number;
  /** Its name stands for all of its members. */
  readonly group?: string | null;
  /** Atoms drawn in any representation. */
  shown(): readonly Atoms[];
}

/** Sets of atoms with names that `text` can use as well, given object by object. */
export interface NamedSets {
  names(): readonly string[];
  atomsOf(name: string, object: string, structure: Structure): Atoms;
}

const NO_SETS: NamedSets = {
  names: () => [],
  atomsOf: (_name, _object, structure) => Atoms.none(structure),
};

/** The atoms of each object that `text` selects. Throws SelectionError when it can't be read. */
export function select(
  text: string,
  objects: readonly Selectable[],
  sets: NamedSets = NO_SETS,
): Atoms[] {
  const groups = new Set(objects.flatMap(({ group }) => group ?? []));
  const names = [...objects.map(({ name }) => name), ...groups, ...sets.names()];
  const selection = parseSelection(text, names);
  const space = new AtomSpace(objects.map((object) => object.structure));
  return space.toAtoms(new Evaluator(space, objects, sets).evaluate(selection));
}

type Location = StructureElement.Location;

/** PyMOL's list (Selector.cpp). */
const BACKBONE: ReadonlySet<string> = new Set(
  `CA C O N OXT H P OP1 OP2 OP3 C1' C2' O2' C3' O3' C4' O4' C5' O5' H1' H3' H4' H2' H2'' H12' H22'
  H5' H5'' H15' H25' HO2' HO3' HO5'`.split(/\s+/),
);

/** Properties that all atoms of a residue share, so they are looked up once for each residue. */
const SHARED: ReadonlySet<Property> = new Set(['chain', 'segi', 'resi', 'resn', 'ss', 'copy']);

class Evaluator {
  constructor(
    private readonly space: AtomSpace,
    private readonly objects: readonly Selectable[],
    private readonly sets: NamedSets,
  ) {}

  evaluate(selection: Selection): Mask {
    switch (selection.kind) {
      case 'class':
        return this.classOf(selection.name);
      case 'match':
        return this.match(selection.property, selection.patterns);
      case 'compare':
        return this.compare(selection.quantity, selection.operator, selection.value);
      case 'object':
        return this.called(selection.names);
      case 'state':
        return this.objectsWhere(({ states }) => selection.state <= states);
      case 'not':
        return this.evaluate(selection.of).map((flag) => flag ^ 1);
      case 'and': {
        const right = this.evaluate(selection.right);
        return this.evaluate(selection.left).map((flag, atom) => flag & right[atom]!);
      }
      case 'or': {
        const right = this.evaluate(selection.right);
        return this.evaluate(selection.left).map((flag, atom) => flag | right[atom]!);
      }
      case 'except':
        return without(this.evaluate(selection.left), this.evaluate(selection.right));
      case 'within':
      case 'near_to':
      case 'beyond': {
        const atoms = this.evaluate(selection.of);
        const target = this.evaluate(selection.target);
        const near = within(this.space.coordinates(), atoms, target, selection.distance);
        if (selection.kind === 'beyond') return without(atoms, near);
        return selection.kind === 'near_to' ? without(near, target) : near;
      }
      case 'around':
      case 'expand': {
        const atoms = this.evaluate(selection.of);
        const everything = this.space.none().fill(1);
        const near = within(this.space.coordinates(), everything, atoms, selection.distance);
        return selection.kind === 'around' ? without(near, atoms) : near;
      }
      case 'neighbor': {
        const atoms = this.evaluate(selection.of);
        return without(this.bondedTo(atoms), atoms);
      }
      case 'bound_to':
        return this.bondedTo(this.evaluate(selection.of));
      case 'extend': {
        let atoms = this.evaluate(selection.of);
        for (let i = 0; i < selection.bonds; i++) {
          const bonded = this.bondedTo(atoms);
          const larger = atoms.map((flag, atom) => flag | bonded[atom]!);
          // Nothing left to reach; a huge number of bonds needn't be counted out.
          if (larger.every((flag, atom) => flag === atoms[atom])) break;
          atoms = larger;
        }
        return atoms;
      }
      case 'complete':
        return this.complete(selection.level, this.evaluate(selection.of));
    }
  }

  // ── Finding atoms by what they are ───────────────────────────────────────

  private classOf(name: ClassName): Mask {
    switch (name) {
      case 'all':
        return this.space.none().fill(1);
      case 'none':
        return this.space.none();
      case 'enabled':
        return this.objectsWhere((object) => object.enabled);
      case 'visible':
        return this.space.toMask(
          this.objects.flatMap(({ enabled, shown }, object) =>
            enabled ? shown().map((atoms) => ({ object, atoms })) : [],
          ),
        );
      case 'polymer':
        return this.residuesWhere(isPolymer);
      case 'polymer.protein':
        return this.residuesWhere(isPolymerProtein);
      case 'polymer.nucleic':
        return this.residuesWhere(isPolymerNucleic);
      case 'solvent':
        return this.residuesWhere((l) => Props.entity.type(l) === 'water');
      case 'organic':
        return this.smallMolecules(true);
      case 'inorganic':
        return this.smallMolecules(false);
      case 'hetatm':
        return this.residuesWhere((l) => Props.residue.group_PDB(l) === 'HETATM');
      case 'hydrogens':
        return this.atomsWhere((l) => element(l) === 'H' || element(l) === 'D');
      case 'metals':
        return this.atomsWhere((l) => isMetal(Props.atom.type_symbol(l)));
      case 'backbone':
        return this.atomsWhere((l) => isPolymer(l) && BACKBONE.has(Props.atom.auth_atom_id(l)));
      case 'sidechain':
        return this.atomsWhere((l) => isPolymer(l) && !BACKBONE.has(Props.atom.auth_atom_id(l)));
    }
  }

  /** What is neither polymer nor water, with or without carbon. */
  private smallMolecules(organic: boolean): Mask {
    const carbon = this.residuesOf(this.atomsWhere((l) => element(l) === 'C'));
    return this.residuesWhere((l, residue) => {
      const small = !isPolymer(l) && Props.entity.type(l) !== 'water';
      return small && !!carbon[residue] === organic;
    });
  }

  private match(property: Property, patterns: readonly Pattern[]): Mask {
    // As in PyMOL: chain a and chain A are different, his and HIS are not.
    const matches = matcher(patterns, property === 'chain' || property === 'segi');
    const test = (location: Location) => {
      switch (property) {
        case 'chain':
          return matches(Props.chain.auth_asym_id(location));
        case 'segi':
          return matches(Props.chain.label_asym_id(location));
        case 'resi': {
          const number = Props.residue.auth_seq_id(location);
          return matches(`${number}${Props.residue.pdbx_PDB_ins_code(location)}`, number);
        }
        case 'resn':
          return matches(Props.atom.auth_comp_id(location));
        case 'name':
          return matches(Props.atom.auth_atom_id(location));
        case 'elem':
          return matches(element(location));
        case 'alt':
          return matches(Props.atom.label_alt_id(location));
        case 'ss':
          return matches(secondaryStructure(location));
        case 'id': {
          const id = Props.atom.id(location);
          return matches(String(id), id);
        }
        case 'index': {
          const index = Props.atom.sourceIndex(location) + 1;
          return matches(String(index), index);
        }
        case 'copy': {
          const copy = copyOf(location.structure, location.unit);
          return matches(String(copy), copy);
        }
      }
    };
    return SHARED.has(property) ? this.residuesWhere(test) : this.atomsWhere(test);
  }

  private compare(quantity: Quantity, operator: Comparison, value: number): Mask {
    const get = {
      b: Props.atom.B_iso_or_equiv,
      q: Props.atom.occupancy,
      x: Props.atom.x,
      y: Props.atom.y,
      z: Props.atom.z,
    }[quantity];
    switch (operator) {
      case '<':
        return this.atomsWhere((l) => get(l) < value);
      case '<=':
        return this.atomsWhere((l) => get(l) <= value);
      case '>':
        return this.atomsWhere((l) => get(l) > value);
      case '>=':
        return this.atomsWhere((l) => get(l) >= value);
      case '=':
        return this.atomsWhere((l) => Math.abs(get(l) - value) < 1e-4);
    }
  }

  /** Objects and named sets share one list of names. */
  private called(names: readonly string[]): Mask {
    const mask = this.objectsWhere(
      ({ name, group }) => names.includes(name) || (!!group && names.includes(group)),
    );
    const parts = this.sets
      .names()
      .filter((name) => names.includes(name))
      .flatMap((name) =>
        this.objects.map((object, i) => ({
          object: i,
          atoms: this.sets.atomsOf(name, object.name, object.structure),
        })),
      );
    if (parts.length === 0) return mask;
    const members = this.space.toMask(parts);
    return mask.map((flag, atom) => flag | members[atom]!);
  }

  private objectsWhere(test: (object: Selectable) => boolean): Mask {
    const mask = this.space.none();
    for (const { object, start, end } of this.space.blocks) {
      if (test(this.objects[object]!)) mask.fill(1, start, end);
    }
    return mask;
  }

  private atomsWhere(test: (location: Location) => boolean): Mask {
    const mask = this.space.none();
    this.forEachBlock((block, location) => {
      for (let atom = block.start; atom < block.end; atom++) {
        location.element = block.unit.elements[atom - block.start]!;
        if (test(location)) mask[atom] = 1;
      }
    });
    return mask;
  }

  /** Like atomsWhere, but asks only about the first atom of each residue. */
  private residuesWhere(test: (location: Location, residue: number) => boolean): Mask {
    const mask = this.space.none();
    this.forEachBlock((block, location) => {
      let last = -1;
      let flag = 0;
      for (let atom = block.start; atom < block.end; atom++) {
        const residue = this.space.residueOf(block, atom);
        if (residue !== last) {
          location.element = block.unit.elements[atom - block.start]!;
          flag = test(location, residue) ? 1 : 0;
          last = residue;
        }
        mask[atom] = flag;
      }
    });
    return mask;
  }

  /** Coarse models have no atoms to ask about, so only `all` and object names select them. */
  private forEachBlock(visit: (block: Block, location: Location) => void): void {
    for (const block of this.space.blocks) {
      if (!Unit.isAtomic(block.unit)) continue;
      const structure = this.objects[block.object]!.structure;
      visit(block, StructureElement.Location.create(structure, block.unit));
    }
  }

  // ── Growing a selection ──────────────────────────────────────────────────

  private bondedTo(atoms: Mask): Mask {
    const bonded = this.space.none();
    for (let atom = 0; atom < atoms.length; atom++) {
      if (atoms[atom]) this.space.forEachNeighbor(atom, (neighbor) => (bonded[neighbor] = 1));
    }
    return bonded;
  }

  private complete(level: Level, atoms: Mask): Mask {
    switch (level) {
      case 'residue': {
        const residues = this.residuesOf(atoms);
        return this.residuesWhere((_, residue) => !!residues[residue]);
      }
      case 'ring':
        return this.ringsOf(atoms);
      case 'chain':
        return this.completeBy(atoms, Props.chain.auth_asym_id);
      case 'segment':
        return this.completeBy(atoms, Props.chain.label_asym_id);
      case 'object': {
        const { blocks } = this.space;
        const touched = new Set(
          blocks.filter((b) => atoms.subarray(b.start, b.end).includes(1)).map((b) => b.object),
        );
        return this.objectsWhere((object) => touched.has(this.objects.indexOf(object)));
      }
      case 'molecule': {
        const found = atoms.slice();
        const waiting: number[] = [];
        for (let atom = 0; atom < atoms.length; atom++) if (atoms[atom]) waiting.push(atom);
        const visit = (neighbor: number) => {
          if (found[neighbor]) return;
          found[neighbor] = 1;
          waiting.push(neighbor);
        };
        while (waiting.length > 0) this.space.forEachNeighbor(waiting.pop()!, visit, true);
        return found;
      }
    }
  }

  /** The rings that any of `atoms` are in. */
  private ringsOf(atoms: Mask): Mask {
    const found = this.space.none();
    for (const { unit, start, end } of this.space.blocks) {
      if (!Unit.isAtomic(unit) || !atoms.subarray(start, end).includes(1)) continue;
      for (const ring of unit.rings.all) {
        const members = Array.from(ring as ArrayLike<number>, (i) => start + i);
        if (members.length > LARGEST_RING || !members.some((atom) => atoms[atom])) continue;
        for (const atom of members) found[atom] = 1;
      }
    }
    return found;
  }

  /** Every atom that shares a chain or segment, in the same object, with one of `atoms`. */
  private completeBy(atoms: Mask, chain: (location: Location) => string): Mask {
    const chains = this.objects.map(() => new Set<string>());
    const touched = this.residuesOf(atoms);
    const owner = (l: Location) =>
      chains[this.objects.findIndex((o) => o.structure === l.structure)]!;
    this.residuesWhere((l, residue) => {
      if (touched[residue]) owner(l).add(chain(l));
      return false;
    });
    return this.residuesWhere((l) => owner(l).has(chain(l)));
  }

  /** A flag for each residue that has any of `atoms`. */
  private residuesOf(atoms: Mask): Uint8Array {
    const residues = new Uint8Array(this.space.residueCount);
    for (const block of this.space.blocks) {
      if (!Unit.isAtomic(block.unit)) continue;
      for (let atom = block.start; atom < block.end; atom++) {
        if (atoms[atom]) residues[this.space.residueOf(block, atom)] = 1;
      }
    }
    return residues;
  }
}

/** Of atoms, as in PyMOL. Larger ones, such as the whole of a porphyrin, aren’t flat rings. */
const LARGEST_RING = 7;

function without(atoms: Mask, excluded: Mask): Mask {
  return atoms.map((flag, atom) => flag & (excluded[atom]! ^ 1));
}

const element = (location: Location) => String(Props.atom.type_symbol(location)).toUpperCase();
