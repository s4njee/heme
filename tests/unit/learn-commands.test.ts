import { describe, expect, it, vi } from 'vitest';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import type { SceneNote, StoredScene } from '../../src/commands/types';
import type { Mutation, Rotamer, Snapshot } from '../../src/engine';
import { fakeContext } from './fake-context';

const ROTAMERS: readonly Rotamer[] = [
  { name: 'm100', frequency: 0.34, chis: [-67, 97] },
  { name: 't60', frequency: 0.18, chis: [-179, 65] },
];

const MUTATION: Mutation = {
  residue: {
    object: '4hhb',
    chain: 'A',
    residueNumber: '87',
    residueName: 'TRP',
    copy: 0,
    atom: 0,
  },
  from: 'HIS',
  to: 'TRP',
  rotamer: ROTAMERS[0]!,
  clashes: [
    {
      atom: 'CZ2',
      with: {
        object: '4hhb',
        chain: 'A',
        residueNumber: '142',
        residueName: 'HEM',
        copy: 0,
        atom: 9,
      },
      otherAtom: 'FE',
      distance: 2.1,
      overlap: 1.25,
    },
  ],
  lost: [],
  gained: [],
  selection: '4hhb and chain A and resi 87',
};

function setup() {
  const taught: { topic: string; item: string }[] = [];
  const scenes = new Map<string, StoredScene>([['001', { snapshot: {} as Snapshot, picture: '' }]]);
  const engine = {
    objects: () => [{ name: '4hhb', states: 1 }],
    entry: () => ({ object: '4hhb', assemblies: [{ id: '1', form: 'tetrameric' }] }),
    rotamers: (component: string) => (component === 'TRP' ? ROTAMERS : []),
    mutate: vi.fn(async () => MUTATION),
    residueFacts: vi.fn(async () => ({ residueName: 'TRP' })),
    // What the commands of a level run.
    show: vi.fn(async () => {}),
    hide: vi.fn(async () => {}),
    setColor: vi.fn(async () => {}),
    setAssembly: vi.fn(async () => {}),
  };
  const log: LogEntry[] = [];
  const context = fakeContext(engine, {
    scenes,
    teach: (topic, item) => void taught.push({ topic, item }),
  });
  const bus = new CommandBus(context, {
    onLog: (entry) => log.push(entry),
    onPending: () => {},
    onHistory: () => {},
  });
  const said = () => log.map(({ text }) => text).join('\n');
  return { bus, scenes, taught, said, engine, context };
}

const noteOf = (scenes: Map<string, StoredScene>): SceneNote | undefined => scenes.get('001')?.note;

describe('the commands that teach (Epic 13)', () => {
  it('opens the Learn panel at a topic, and says when there is no such topic', async () => {
    const { bus, taught, said } = setup();
    expect(await bus.run('learn amino_acids, TRP')).toBe(true);
    expect(taught).toEqual([{ topic: 'amino_acids', item: 'TRP' }]);
    expect(await bus.run('learn nonsense')).toBe(false);
    expect(said()).toContain('There is nothing to learn called “nonsense”');
  });

  it('shows a level of structure by running ordinary commands', async () => {
    const { bus, taught, said } = setup();
    expect(await bus.run('level quaternary')).toBe(true);
    expect(said()).toContain('as cartoon, 4hhb and polymer');
    expect(said()).toContain('set assembly, 1, 4hhb');
    expect(said()).toContain('Quaternary structure');
    expect(taught.at(-1)).toEqual({ topic: 'levels', item: 'quaternary' });
  });

  it('lists the tours, opens one, and refuses one it doesn’t have', async () => {
    const { bus, taught, said } = setup();
    expect(await bus.run('tour')).toBe(true);
    expect(said()).toContain('oxygen — Carrying oxygen');
    expect(await bus.run('tour triad')).toBe(true);
    expect(taught.at(-1)).toEqual({ topic: 'tour', item: 'triad' });
    expect(await bus.run('tour oxigen')).toBe(false);
    expect(said()).toContain('Did you mean “oxygen”?');
  });

  it('puts narration and a question on a scene, and takes them off again', async () => {
    const { bus, scenes, said } = setup();
    expect(await bus.run('narrate 001, The pocket, The iron is held by a histidine.')).toBe(true);
    expect(noteOf(scenes)).toEqual({
      title: 'The pocket',
      text: 'The iron is held by a histidine.',
    });
    expect(await bus.run('question 001, select, Which residue holds the iron?')).toBe(true);
    expect(noteOf(scenes)?.question).toEqual({
      kind: 'select',
      prompt: 'Which residue holds the iron?',
    });
    // Narrating again keeps the question.
    expect(await bus.run('narrate 001, The pocket, Look from the side.')).toBe(true);
    expect(noteOf(scenes)?.question?.kind).toBe('select');
    expect(await bus.run('question 001, none')).toBe(true);
    expect(noteOf(scenes)?.question).toBeUndefined();
    expect(await bus.run('narrate 001')).toBe(true);
    expect(noteOf(scenes)).toBeUndefined();
    expect(await bus.run('narrate 002, Nothing, There')).toBe(false);
    expect(said()).toContain('There is no scene called “002”');
  });

  it('names the lesson', async () => {
    const { bus, context, said } = setup();
    expect(await bus.run('lesson Oxygen binding')).toBe(true);
    expect(context.notes.lesson).toBe('Oxygen binding');
    expect(said()).toContain('“Oxygen binding”');
  });

  it('lists the rotamers of an amino acid', async () => {
    const { bus, said } = setup();
    expect(await bus.run('rotamers TRP')).toBe(true);
    expect(said()).toContain('Tryptophan, 2 rotamers');
    expect(said()).toContain('m100 34% — χ -67°, 97°');
    expect(await bus.run('rotamers GLY')).toBe(false);
    expect(said()).toContain('Glycine has no side chain');
    expect(await bus.run('rotamers XYZ')).toBe(false);
    expect(said()).toContain('isn’t one of them');
  });

  it('changes a residue and says what the new side chain runs into', async () => {
    const { bus, engine, taught, said } = setup();
    expect(await bus.run('mutate chain A and resi 87, TRP, m100')).toBe(true);
    expect(engine.mutate).toHaveBeenCalledWith('chain A and resi 87', 'TRP', { rotamer: 'm100' });
    expect(said()).toContain('is now tryptophan');
    expect(said()).toContain('in rotamer m100, which is seen 34% of the time');
    expect(said()).toContain('1 clash, the worst 1.25 Å into another atom');
    expect(taught.at(-1)).toEqual({ topic: 'residue', item: '4hhb and chain A and resi 87' });
  });
});
