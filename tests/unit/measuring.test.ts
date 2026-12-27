import { describe, expect, it } from 'vitest';
import type { AtomInfo } from '../../src/engine';
import {
  click,
  hintFor,
  type Lookup,
  type Measuring,
  placeFor,
  START,
} from '../../src/state/measuring';

const atom = (residueNumber: string, atomName: string) =>
  ({
    object: '4hhb',
    chain: 'A',
    residueName: 'HIS',
    residueNumber,
    atomName,
    altLoc: '',
    copy: null,
  }) as unknown as AtomInfo;

const lookup = (names: readonly string[], inRing = 1): Lookup => ({
  count: () => inRing,
  list: () => names,
});

const place = (number: string) => placeFor(atom(number, 'CA'), 'atoms', lookup([]));

/** Click these residues one after the other. */
function clickAll(start: Measuring, numbers: readonly string[]) {
  let now = start;
  let command = null;
  for (const number of numbers) ({ next: now, command } = click(now, place(number)));
  return { now, command };
}

describe('what a click means', () => {
  it('is an atom, a ring or a residue', () => {
    const one = atom('87', 'NE2');
    expect(placeFor(one, 'atoms', lookup([]))).toMatchObject({ label: 'HIS 87 NE2' });
    expect(placeFor(one, 'residues', lookup([]))).toMatchObject({ label: 'HIS 87' });
    const ring = placeFor(one, 'rings', lookup([]));
    expect(ring).toMatchObject({ expression: expect.stringMatching(/^byring \(.*name NE2.*\)$/) });
  });
  it('is one atom of the residue on a cartoon', () => {
    const cartoon = atom('87', '');
    expect(placeFor(cartoon, 'atoms', lookup(['N', 'CA', 'C']))).toMatchObject({
      label: 'HIS 87 CA',
    });
    expect(placeFor(cartoon, 'atoms', lookup(['P', "C4'"]))).toMatchObject({
      label: "HIS 87 C4'",
    });
    expect(placeFor(cartoon, 'atoms', lookup(['ZN']))).toMatchObject({ label: 'HIS 87 ZN' });
  });
  it('is nothing outside a ring', () => {
    const none = placeFor(atom('87', 'CA'), 'rings', lookup([], 0));
    const { next, command } = click(START, none);
    expect(command).toBeNull();
    expect(hintFor(next)).toBe('HIS 87 CA isn’t in a ring. Click the first atom.');
  });
});

describe('clicking', () => {
  it('measures once there are enough atoms, and starts again', () => {
    expect(clickAll(START, ['1']).command).toBeNull();
    const { now, command } = clickAll(START, ['1', '2']);
    expect(command).toMatchObject({ name: 'distance' });
    expect(Object.values(command!.args)).toHaveLength(2);
    expect(now.clicked).toEqual([]);
  });
  it('takes three for an angle and four for a dihedral', () => {
    const angle = clickAll({ ...START, kind: 'angle' }, ['1', '2', '3']).command!;
    expect([angle.name, Object.keys(angle.args)]).toEqual([
      'angle',
      ['name', 'selection1', 'selection2'],
    ]);
    const dihedral = clickAll({ ...START, kind: 'dihedral' }, ['1', '2', '3', '4']).command!;
    expect([dihedral.name, Object.keys(dihedral.args)]).toEqual([
      'dihedral',
      ['name', 'selection1', 'selection2', 'selection3'],
    ]);
  });
  it('takes an atom back when it is clicked again', () => {
    const { now } = clickAll({ ...START, kind: 'angle' }, ['1', '2', '1']);
    expect(now.clicked.map(({ label }) => label)).toEqual(['HIS 2 CA']);
  });
  it('asks for the centres of rings and residues', () => {
    const argsOf = (from: Measuring['from']) =>
      clickAll({ ...START, from }, ['1', '2']).command!.args;
    expect(argsOf('rings')).toMatchObject({ mode: '4' });
    expect(argsOf('residues')).toMatchObject({ mode: 'mass' });
  });
  it('says what comes next', () => {
    expect(hintFor(START)).toBe('Click the first atom of 2.');
    expect(hintFor(clickAll(START, ['1']).now)).toBe('HIS 1 CA. Click the second atom.');
  });
});
