import { expect, it } from 'vitest';
import { Structure } from 'molstar/lib/mol-model/structure';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { matchAtoms } from '../../src/engine/molstar/structure/carry-over';
import { select } from '../../src/engine/molstar/structure/evaluate';
import { measure, NamedSelections } from '../../src/engine/molstar/structure/selections';
import { loadAssembly, loadFixture, loadModels } from './load-fixture';

const selectable = (name: string, structure: Structure) => ({
  name,
  structure,
  enabled: true,
  states: 1,
  shown: () => [],
});

it('can be used inside other selections, by name', async () => {
  const objects = [selectable('4hhb', await loadFixture('4hhb'))];
  const named = new NamedSelections();
  const count = (text: string) => Atoms.size(select(text, objects, named)[0]!);

  named.set('site', [{ object: '4hhb', atoms: select('resn HEM and chain A', objects)[0]! }]);
  expect(count('site')).toBe(43);
  expect(count('site and name FE')).toBe(1);
  expect(count('not site')).toBe(4779 - 43);
  expect(count('byres site around 4')).toBeGreaterThan(50);
  expect(() => count('sight')).toThrow();

  // A name can stand for something made from itself.
  named.set('site', [{ object: '4hhb', atoms: select('site and elem N', objects, named)[0]! }]);
  expect(count('site')).toBe(4);
});

it('counts atoms, residues and chains', async () => {
  const objects = [selectable('4hhb', await loadFixture('4hhb'))];
  const of = (text: string) => measure(select(text, objects));
  expect(of('resn HEM')).toEqual({ atoms: 172, residues: 4, chains: 4 });
  expect(of('polymer')).toMatchObject({ residues: 574, chains: 4 });
  expect(of('none')).toEqual({ atoms: 0, residues: 0, chains: 0 });
});

it('follows an object to another assembly or state', async () => {
  const [insulin] = await loadModels('4ins');
  const single = Structure.ofModel(insulin!);
  const hexamer = await loadAssembly(insulin!, '3');
  const named = new NamedSelections();
  const chains = select('chain B and name CA', [selectable('4ins', single)])[0]!;
  named.set('backbone', [{ object: '4ins', atoms: chains }]);
  const same = matchAtoms(insulin!, insulin!)!;
  named.carry('4ins', same, hexamer);
  expect(Atoms.size(chains)).toBe(30);
  expect(Atoms.size(named.atomsOf('backbone', '4ins', hexamer))).toBe(90);

  const third = select('copy 3 and chain B and name CA', [selectable('4ins', hexamer)])[0]!;
  named.set('backbone', [{ object: '4ins', atoms: third }]);
  expect(Atoms.areEqual(named.atomsOf('backbone', '4ins', hexamer), third)).toBe(true);
  const one = select('copy 1 and chain B and name CA', [selectable('4ins', hexamer)])[0]!;
  expect(named.isActive('4ins', third)).toBe(true);
  expect(named.isActive('4ins', one)).toBe(false);
  named.carry('4ins', same, single);
  expect(Atoms.areEqual(named.atomsOf('backbone', '4ins', single), chains)).toBe(true);

  const [first, second] = await loadModels('1d3z');
  const from = Structure.ofModel(first!);
  const lysines = select('resn LYS', [selectable('1d3z', from)])[0]!;
  named.set('lysines', [{ object: '1d3z', atoms: lysines }]);
  const to = Structure.ofModel(second!);
  named.carry('1d3z', matchAtoms(first!, second!)!, to);
  const there = named.atomsOf('lysines', '1d3z', to);
  expect(Atoms.size(there)).toBe(Atoms.size(lysines));
});

it('forgets objects that are gone', async () => {
  const structure = await loadFixture('1crn');
  const named = new NamedSelections();
  named.set('all_of_it', [{ object: '1crn', atoms: Atoms.all(structure) }]);
  expect(named.isActive('1crn', Atoms.all(structure))).toBe(true);
  named.forget('1crn');
  expect(named.names()).toEqual([]);
  expect(named.active).toBeNull();
});
