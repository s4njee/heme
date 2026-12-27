import { beforeAll, describe, expect, it } from 'vitest';
import type { Structure } from 'molstar/lib/mol-model/structure';
import { formatCommand, parseCommand } from '../../src/commands/parser';
import { CONTACT_KINDS } from '../../src/engine';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { select } from '../../src/engine/molstar/structure/evaluate';
import { stepCommands, tour, tourAbout, TOUR_BONDS, tours } from '../../src/learn/tours';
import { parseSelection } from '../../src/selection/parser';
import { loadFixture } from './load-fixture';

/** Every argument of a command that is a selection. */
function selectionsIn(text: string): string[] {
  const { name, args } = parseCommand(text);
  // This one takes the name of an object.
  if (name === 'set') return [];
  return Object.entries(args).flatMap(([key, value]) =>
    /^(selection\d?|mobile|target)$/.test(key) && value ? [value] : [],
  );
}

const steps = tours().flatMap((one) =>
  one.steps.map((step, i) => ({ tour: one, step, label: `${one.id}, step ${i + 1}` })),
);

describe('the tours that come with Heme (E13-S6)', () => {
  it('covers what the plan promises', () => {
    expect(tours().map(({ id }) => id)).toEqual([
      'oxygen',
      'triad',
      'lysozyme',
      'dna',
      'gfp',
      'antibody',
      'channel',
      'insulin',
      'collagen',
      'atp-synthase',
    ]);
  });

  it('finds a tour by its id, and by an entry that it shows', () => {
    expect(tour('OXYGEN')?.id).toBe('oxygen');
    expect(tour('nothing')).toBeNull();
    expect(tourAbout('4hhb')?.id).toBe('oxygen');
    expect(tourAbout('9xyz')).toBeNull();
  });

  it.each(steps)('$label can be read and typed', ({ tour: whole, step }) => {
    expect(step.title).not.toBe('');
    // Longer than this doesn’t fit next to the picture, and nobody reads it.
    expect(step.text.length).toBeGreaterThan(100);
    expect(step.text.length).toBeLessThan(520);
    expect(step.shows.length).toBeGreaterThan(0);
    for (const name of step.shows) expect(whole.entries).toContain(name);
    for (const text of stepCommands(step, [TOUR_BONDS])) {
      const command = parseCommand(text);
      // A link keeps what `formatCommand` makes of it.
      expect(parseCommand(formatCommand(command))).toEqual(command);
      for (const selection of selectionsIn(text)) {
        expect(() => parseSelection(selection, whole.entries), text).not.toThrow();
        // Whatever else is open has to stay as it is.
        const names = whole.entries.filter((name) => selection.includes(name));
        expect(names.length, text).toBeGreaterThan(0);
        for (const name of names) expect(step.shows).toContain(name);
      }
      if (command.name !== 'interactions') continue;
      expect(command.args.name).toBe(TOUR_BONDS);
      for (const kind of command.args.types!.split(' ')) expect(CONTACT_KINDS).toContain(kind);
    }
  });

  it('starts each step from a clean scene, and only deletes lines that are there', () => {
    const step = tour('oxygen')!.steps[7]!;
    const fresh = stepCommands(step);
    expect(fresh.slice(0, 3)).toEqual(['unfocus', 'disable all', 'enable 4HHB 2DN1']);
    expect(fresh).toContain('hide everything, 2DN1');
    expect(fresh.slice(-step.commands.length)).toEqual(step.commands);
    expect(stepCommands(step, ['contacts01', TOUR_BONDS])).toContain(`delete ${TOUR_BONDS}`);
  });
});

describe('what the tours point at', () => {
  const structures = new Map<string, Structure>();
  beforeAll(async () => {
    const ids = ['4HHB', '1BNA', '4INS'];
    const loaded = await Promise.all(ids.map((id) => loadFixture(id.toLowerCase())));
    ids.forEach((id, i) => structures.set(id, loaded[i]!));
  });

  /** The steps that show only entries which the tests have a file of. */
  const known = steps.filter(({ step }) =>
    step.shows.every((name) => ['4HHB', '1BNA', '4INS'].includes(name)),
  );

  it.each(known)('$label selects something every time', ({ step }) => {
    const objects = step.shows.map((name) => ({
      name,
      structure: structures.get(name)!,
      enabled: true,
      states: 1,
      shown: () => [],
    }));
    for (const text of step.commands) {
      for (const selection of selectionsIn(text)) {
        const found = select(selection, objects).reduce((sum, one) => sum + Atoms.size(one), 0);
        expect(found, text).toBeGreaterThan(0);
      }
    }
  });
});
