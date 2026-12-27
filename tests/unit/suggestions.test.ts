import { describe, expect, it } from 'vitest';
import { parseCommand } from '../../src/commands/parser';
import type { EntryFacts, ObjectSummary } from '../../src/engine';
import { suggestionsFor } from '../../src/learn/suggestions';
import { parseSelection } from '../../src/selection/parser';
import { placesOf } from '../../src/state/learn';

const entity = (kind: string, component = '') => ({ kind, component, chemicalName: '' });
const chain = (id: string) => ({ id, selection: `chain ${id}`, parts: [{ kind: 'polymer' }] });

function suggested(facts: Partial<EntryFacts>, chains: readonly string[]) {
  const all = {
    pdb: '',
    entities: [],
    predicted: false,
    states: 1,
    assemblies: [],
    ...facts,
  } as unknown as EntryFacts;
  const object = { name: 'thing', parts: chains.map(chain) } as unknown as ObjectSummary;
  const oneOf = (component: string) => `thing and chain A and resi 1 and resn ${component}`;
  return suggestionsFor(all, object, oneOf).map(({ command }) => command);
}
const entities = (...all: ReturnType<typeof entity>[]) => all as unknown as EntryFacts['entities'];

describe('what to do next (E13-S12)', () => {
  const everything = [
    ...suggested({ entities: entities(entity('protein'), entity('ligand', 'HEM')) }, ['A', 'B']),
    ...suggested({ entities: entities(entity('protein'), entity('ion', 'ZN')), states: 10 }, ['A']),
    ...suggested({ entities: entities(entity('dna')) }, ['A', 'B']),
    ...suggested({ entities: entities(entity('protein')), predicted: true }, ['A']),
    ...suggested(
      { entities: entities(entity('protein')), assemblies: [{ id: '2', form: 'dimeric' }] },
      ['A'],
    ),
  ];
  it.each([...new Set(everything)])('“%s” can be run', (text) => {
    const { args } = parseCommand(text);
    for (const [key, value] of Object.entries(args)) {
      if (/^selection\d?$/.test(key) && value) {
        expect(() => parseSelection(value, ['thing'])).not.toThrow();
      }
    }
  });
  it('looks at an interface between two chains, and only then', () => {
    const interfaces = (chains: string[]) =>
      suggested({ entities: entities(entity('protein')) }, chains).filter((one) =>
        one.startsWith('interface'),
      );
    expect(interfaces(['A', 'B', 'C'])).toEqual([
      'interface thing and chain A and polymer, thing and chain B and polymer',
    ]);
    expect(interfaces(['A'])).toEqual([]);
  });
  it('plays the states of an ensemble', () => {
    expect(suggested({ states: 10 }, ['A'])).toContain('mplay thing');
    expect(suggested({ states: 1 }, ['A'])).not.toContain('mplay thing');
  });
});

describe('where a UniProt feature falls (E13-S9)', () => {
  const alignment = { accession: 'P1', chain: 'A', from: 25, to: 110, authorFrom: 1 };
  const places = (kind: 'domain' | 'disulfide', from: number, to: number) =>
    placesOf({ kind, from, to }, alignment as never);
  it('covers a domain, as far as the chain goes', () => {
    expect(places('domain', 30, 200)).toEqual([{ from: 6, to: 86 }]);
    expect(places('domain', 1, 20)).toEqual([]);
  });
  it('marks only the two ends of a disulfide bond', () => {
    expect(places('disulfide', 30, 100)).toEqual([
      { from: 6, to: 6 },
      { from: 76, to: 76 },
    ]);
    expect(places('disulfide', 10, 100)).toEqual([{ from: 76, to: 76 }]);
    expect(places('disulfide', 31, 31)).toEqual([{ from: 7, to: 7 }]);
  });
});
