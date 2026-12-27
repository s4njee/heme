import { describe, expect, it } from 'vitest';
import type { AtomInfo, FocusSummary, Pick, SelectionSummary } from '../../src/engine';
import { Atoms, describeAtom } from '../../src/engine/molstar/structure/atoms';
import { extendTo } from '../../src/engine/molstar/structure/geometry';
import { expressionFor } from '../../src/selection/pick';
import { actionFor } from '../../src/state/picking';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const iron = {
  object: '4hhb',
  copy: null,
  chain: 'A',
  residueName: 'HEM',
  residueNumber: '142',
  atomName: 'FE',
};

/** Whichever way Mol* stores them. */
const sameAtoms = (a: Atoms, b: Atoms) =>
  Atoms.size(a) === Atoms.size(b) && Atoms.size(Atoms.intersect(a, b)) === Atoms.size(a);

describe('expressionFor', () => {
  it('writes what a person would', () => {
    expect(expressionFor(iron, 'atom')).toBe('4hhb and chain A and resi 142 and name FE');
    expect(expressionFor(iron, 'residue')).toBe('4hhb and chain A and resi 142');
    expect(expressionFor(iron, 'chain')).toBe('4hhb and chain A');
    expect(expressionFor(iron, 'object')).toBe('4hhb');
  });

  it('selects exactly what was clicked', async () => {
    const structure = await loadFixture('4hhb');
    const count = (granularity: Parameters<typeof expressionFor>[1]) =>
      Atoms.size(selectIn(structure, expressionFor(iron, granularity)));
    expect(count('atom')).toBe(1);
    expect(count('residue')).toBe(43);
    expect(count('object')).toBe(4779);
  });

  it('agrees with what the pointer lights up', async () => {
    const structure = await loadFixture('4hhb');
    const clicked = selectIn(structure, 'chain A and resi 142 and name FE');
    for (const granularity of ['atom', 'residue', 'chain', 'object'] as const) {
      const lit = extendTo(granularity, clicked);
      const selected = selectIn(structure, expressionFor(iron, granularity));
      expect(sameAtoms(lit, selected), granularity).toBe(true);
    }
  });

  it('means the copy that was clicked in an assembly', async () => {
    const [insulin] = await loadModels('4ins');
    const hexamer = await loadAssembly(insulin!, '3');
    const histidine = {
      ...iron,
      residueName: 'HIS',
      copy: 2,
      chain: 'B',
      residueNumber: '10',
      atomName: 'NE2',
    };
    const expression = expressionFor(histidine, 'atom');
    expect(expression).toBe('4hhb and copy 2 and chain B and resi 10 and name NE2');
    const atom = selectIn(hexamer, expression);
    expect(Atoms.size(atom)).toBe(1);
    expect(Atoms.size(selectIn(hexamer, 'chain B and resi 10 and name NE2'))).toBe(3);
    expect(describeAtom('4hhb', 0, atom)).toMatchObject(histidine);
    for (const granularity of ['residue', 'chain'] as const) {
      const selected = selectIn(hexamer, expressionFor(histidine, granularity));
      expect(sameAtoms(extendTo(granularity, atom), selected), granularity).toBe(true);
    }
  });

  it('quotes names that mean something else to the parser', async () => {
    const structure = await loadFixture('1bna');
    const sugar = { ...iron, residueNumber: '5', atomName: "O5'" };
    expect(Atoms.size(selectIn(structure, expressionFor(sugar, 'atom')))).toBe(1);
    const odd = { ...iron, chain: 'or', residueNumber: '-3', atomName: 'C*' };
    expect(expressionFor(odd, 'atom')).toBe('4hhb and chain "or" and resi \\-3 and name "C*"');
    expect(() => selectIn(structure, expressionFor(odd, 'atom'))).not.toThrow();
  });
});

describe('actionFor', () => {
  const pick = (change: Partial<Pick> = {}): Pick => ({
    atom: iron as AtomInfo,
    button: 'left',
    double: false,
    extend: false,
    selected: false,
    x: 0,
    y: 0,
    ...change,
  });
  const simple = { granularity: 'residue', mouseMode: 'simple' } as const;
  const pymol = { granularity: 'residue', mouseMode: 'pymol' } as const;
  const sele = [{ name: 'sele', active: true } as SelectionSummary];
  const residue = '4hhb and chain A and resi 142';
  const select = (selection: string) => ({ name: 'select', args: { name: 'sele', selection } });

  it('selects on a click, and starts again on the next one', () => {
    expect(actionFor(pick(), simple, [])).toEqual(select(residue));
    expect(actionFor(pick(), simple, sele)).toEqual(select(residue));
  });

  it('looks at a ligand on the first click, and selects it on the next', () => {
    const ligand = pick({ atom: { ...iron, kind: 'ligand' } as AtomInfo });
    const focus = { name: 'focus', args: { selection: residue } };
    expect(actionFor(ligand, simple, [])).toEqual(focus);
    const focused = { selections: [residue] } as unknown as FocusSummary;
    expect(actionFor(ligand, simple, [], focused)).toEqual(select(residue));
    // Whoever wants atoms or chains, or PyMOL's mouse, gets them.
    expect(actionFor(ligand, { ...simple, granularity: 'chain' }, [])).toMatchObject({
      name: 'select',
    });
    expect(actionFor(ligand, pymol, [])).toEqual(select(residue));
    expect(actionFor({ ...ligand, extend: true }, simple, [])).toEqual(select(residue));
  });

  it('adds and takes away with Shift, or always with PyMOL’s mouse', () => {
    const more = select(`sele or (${residue})`);
    const less = select(`sele and not (${residue})`);
    expect(actionFor(pick({ extend: true }), simple, sele)).toEqual(more);
    expect(actionFor(pick({ extend: true, selected: true }), simple, sele)).toEqual(less);
    expect(actionFor(pick(), pymol, sele)).toEqual(more);
    expect(actionFor(pick({ selected: true }), pymol, sele)).toEqual(less);
  });

  it('starts a new selection rather than change one that has a name', () => {
    const site = [{ name: 'site', active: true } as SelectionSummary];
    expect(actionFor(pick({ extend: true }), simple, site)).toEqual(select(residue));
  });

  it('centres on a double click and on the middle button', () => {
    const center = { name: 'center', args: { selection: residue } };
    expect(actionFor(pick({ double: true }), simple, sele)).toEqual(center);
    expect(actionFor(pick({ button: 'middle' }), pymol, sele)).toEqual(center);
  });

  it('opens the menu on an atom, and clears the selection on empty space', () => {
    expect(actionFor(pick({ button: 'right' }), simple, [])).toBe('menu');
    expect(actionFor(pick({ atom: null, button: 'right' }), simple, sele)).toBeNull();
    expect(actionFor(pick({ atom: null }), simple, sele)).toEqual({ name: 'deselect', args: {} });
    expect(actionFor(pick({ atom: null }), simple, [])).toBeNull();
    expect(actionFor(pick({ atom: null, extend: true }), simple, sele)).toBeNull();
  });
});
