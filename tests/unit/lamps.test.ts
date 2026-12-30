import { StructureElement } from 'molstar/lib/mol-model/structure';
import { expect, it } from 'vitest';
import { Atoms, classifyAtoms } from '../../src/engine/molstar/structure/atoms';
import { atomsOfLamps, lampsIn } from '../../src/engine/molstar/structure/lamps';
import { loadFixture, selectIn } from './load-fixture';

it('puts a lamp in the middle of each residue', async () => {
  const structure = await loadFixture('4hhb');
  const ligands = classifyAtoms(structure).ligand;
  const lamps = lampsIn(ligands);
  const hemes = lamps.filter(({ size }) => size === 43);
  expect(hemes).toHaveLength(4);

  // The iron is nearly in the middle of a heme.
  const iron = StructureElement.Loci.getBoundary(selectIn(structure, 'chain A and name FE'));
  const away = hemes.map(({ place }) =>
    Math.hypot(...place.map((x, axis) => x - iron.sphere.center[axis]!)),
  );
  expect(Math.min(...away)).toBeLessThan(2);

  const shining = atomsOfLamps(ligands, hemes);
  expect(Atoms.areEqual(shining, selectIn(structure, 'resn HEM'))).toBe(true);
});

it('has no lamps without atoms', async () => {
  const structure = await loadFixture('1crn');
  expect(lampsIn(Atoms.none(structure))).toEqual([]);
});
