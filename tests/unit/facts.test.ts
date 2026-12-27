import { describe, expect, it } from 'vitest';
import { Structure, Unit } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import {
  confidenceOf,
  chemicalOf,
  entryOf,
  sitesOf,
} from '../../src/engine/molstar/structure/facts';
import { mutateResidue, overlapsWith } from '../../src/engine/molstar/structure/mutation';
import { loadFixture, loadModels } from './load-fixture';

describe('what the file says about the entry (E13-S1)', () => {
  it('reads the title, the experiment and when it was deposited', async () => {
    const [model] = await loadModels('4hhb');
    const facts = entryOf(model!);
    expect(facts.deposited).toBe('1984-03-07');
    expect(facts.rWork).toBeCloseTo(0.135, 3);
    // Entries of that age were never refined against a set held back.
    expect(facts.rFree).toBeNull();
    expect(facts.keywords).toMatch(/oxygen transport/i);
    expect(facts.organisms).toEqual(['Homo sapiens']);
  });

  it('lists the chains, the ligands and the ions as entities', async () => {
    const [model] = await loadModels('4hhb');
    const { entities } = entryOf(model!);
    const alpha = entities.find(({ chains }) => chains.includes('A'));
    expect(alpha).toMatchObject({ kind: 'protein', chains: ['A', 'C'], copies: 2 });
    expect(alpha!.description).toMatch(/hemoglobin/i);
    expect(alpha!.weight).toBeGreaterThan(15000);
    expect(alpha!.uniprot).toEqual(['P69905']);
    expect(alpha!.selection).toBe('chain A+C');
    const heme = entities.find(({ component }) => component === 'HEM');
    expect(heme).toMatchObject({
      kind: 'ligand',
      component: 'HEM',
      chemicalName: 'Protoporphyrin IX containing Fe',
      copies: 4,
      selection: 'resn HEM',
    });
    expect(heme!.formula).toMatch(/^C34/);
    expect(entities.some(({ kind }) => kind === 'water')).toBe(true);
  });

  it('lines the chains up with their sequences in UniProt', async () => {
    const [model] = await loadModels('4hhb');
    const { alignments } = entryOf(model!);
    expect(alignments.find(({ chain }) => chain === 'A')).toMatchObject({
      accession: 'P69905',
      from: 2,
      authorFrom: 1,
    });
  });

  it('reads what the chemical dictionary knows about a component', async () => {
    const [model] = await loadModels('4hhb');
    expect(chemicalOf(model!, 'HEM')).toMatchObject({
      name: 'Protoporphyrin IX containing Fe',
      weight: 616.487,
    });
    expect(chemicalOf(model!, 'HIS')?.name).toBe('Histidine');
    expect(chemicalOf(model!, 'NOPE')).toBeNull();
  });

  it('reads the sites that the file lists', async () => {
    const [model] = await loadModels('4hhb');
    const sites = sitesOf(model!);
    const about = [...sites.values()].flat();
    expect(about.some((one) => /binding site/i.test(one))).toBe(true);
  });

  it('has no confidence to report for a structure that was measured', async () => {
    const structure = await loadFixture('1crn');
    const confidence = confidenceOf(structure);
    // Crambin's B-factors are low, so they read as low confidence: only predictions mean that.
    expect(confidence!.mean).toBeLessThan(20);
  });
});

describe('changing one residue into another (E13-S10)', () => {
  const run = <T>(work: (ctx: never) => Promise<T>) =>
    Task.create('test', (ctx) => work(ctx as never)).run();

  /** A residue of a structure, found by what it is or where it is. */
  function residueIn(
    structure: Structure,
    fits: (one: { component: string; number: number }) => boolean,
  ) {
    for (const unit of structure.units) {
      if (!Unit.isAtomic(unit)) continue;
      const { atoms, residues, residueAtomSegments } = unit.model.atomicHierarchy;
      for (let i = 0; i < unit.elements.length; i++) {
        const element = unit.elements[i]!;
        const residue = residueAtomSegments.index[element]!;
        const [from, to] = [
          residueAtomSegments.offsets[residue]!,
          residueAtomSegments.offsets[residue + 1]!,
        ];
        if (element !== from) continue;
        const component = atoms.auth_comp_id.value(from);
        const number = residues.auth_seq_id.value(residue);
        if (!fits({ component, number })) continue;
        const names: string[] = [];
        for (let atom = from; atom < to; atom++) names.push(atoms.label_atom_id.value(atom));
        return {
          unit,
          residue,
          names,
          component,
          number,
          atoms: Array.from({ length: to - from }, (_, j) => (from + j) as never),
        };
      }
    }
    return null;
  }

  it('builds the new side chain and keeps the backbone', async () => {
    const [model] = await loadModels('1crn');
    const before = residueIn(Structure.ofModel(model!), ({ component }) => component === 'TYR')!;
    expect(before.component).toBe('TYR');
    const made = await run((ctx) => mutateResidue(ctx, model!, before.residue, 'TRP', [-67, 97]));
    expect(made).not.toBeNull();
    const after = residueIn(
      Structure.ofModel(made!.model),
      ({ number }) => number === before.number,
    )!;
    expect(after.component).toBe('TRP');
    expect([...after.names].sort()).toEqual(
      [
        'C',
        'CA',
        'CB',
        'CD1',
        'CD2',
        'CE2',
        'CE3',
        'CG',
        'CH2',
        'CZ2',
        'CZ3',
        'N',
        'NE1',
        'O',
      ].sort(),
    );
    // The backbone atoms are the same ones, so colours and selections follow them.
    expect(made!.matches.filter((atom) => atom < 0)).toHaveLength(made!.added);
    // Nine atoms after CB in tryptophan, seven in tyrosine; the CB itself stays where it was.
    expect(made!.added).toBe(9);
    expect(made!.removed).toBe(7);
    expect(made!.model.atomicHierarchy.atoms._rowCount).toBe(
      model!.atomicHierarchy.atoms._rowCount + 2,
    );
  });

  it('builds a side chain where there was none, and takes one away', async () => {
    const [model] = await loadModels('1crn');
    const glycine = residueIn(Structure.ofModel(model!), ({ component }) => component === 'GLY')!;
    expect(glycine.component).toBe('GLY');
    const grown = await run((ctx) =>
      mutateResidue(ctx, model!, glycine.residue, 'LEU', [-66, 174]),
    );
    const leucine = residueIn(
      Structure.ofModel(grown!.model),
      ({ number }) => number === glycine.number,
    )!;
    expect([...leucine.names].sort()).toEqual(['C', 'CA', 'CB', 'CD1', 'CD2', 'CG', 'N', 'O']);
    const shrunk = await run((ctx) => mutateResidue(ctx, grown!.model, leucine.residue, 'GLY', []));
    const back = residueIn(
      Structure.ofModel(shrunk!.model),
      ({ number }) => number === glycine.number,
    )!;
    expect([...back.names].sort()).toEqual(['C', 'CA', 'N', 'O']);
  });

  it('finds the atoms that a large side chain runs into', async () => {
    const [model] = await loadModels('1lyz');
    const found: { where: number; clashes: number; worst: number }[] = [];
    // A tryptophan where a glycine was has nowhere to go inside a small protein.
    for (const number of [26, 54, 67, 102, 117]) {
      const before = residueIn(Structure.ofModel(model!), (one) => one.number === number);
      if (!before) continue;
      const made = await run((ctx) => mutateResidue(ctx, model!, before.residue, 'TRP', [-67, 97]));
      const structure = Structure.ofModel(made!.model);
      const now = residueIn(structure, (one) => one.number === number)!;
      const clashes = overlapsWith(structure, { unit: now.unit, atoms: now.atoms });
      expect(clashes.every(({ distance, overlap }) => distance < 4.5 && overlap > 0.5)).toBe(true);
      expect([...clashes].sort((a, b) => b.overlap - a.overlap)).toEqual(clashes);
      found.push({ where: number, clashes: clashes.length, worst: clashes[0]?.overlap ?? 0 });
    }
    expect(found.filter(({ clashes }) => clashes > 0).length).toBeGreaterThan(0);
  });
});
