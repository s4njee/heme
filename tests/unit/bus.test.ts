import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import { FileShelf } from '../../src/data/files';
import { fakeContext } from './fake-context';
import { DEFAULT_DRAWING, type Engine, type ObjectSummary } from '../../src/engine';

const hemoglobin: ObjectSummary = {
  name: '4hhb',
  title: 'Hemoglobin',
  enabled: true,
  atoms: 1,
  residues: 1,
  chains: ['A'],
  chainCount: 1,
  ligands: [],
  waters: 0,
  states: 1,
  state: 1,
  assemblies: [],
  assembly: null,
  polymerRepresentations: ['cartoon'],
  unitCell: false,
  drawing: DEFAULT_DRAWING,
  hydrogens: false,
  alternates: [],
  alternateResidues: 0,
  predicted: false,
  legends: [],
  parts: [],
  experiment: null,
  group: null,
  allStates: false,
};

function setup(overrides: Partial<Engine> = {}) {
  const engine = {
    load: vi.fn(async (name: string) => ({ ...hemoglobin, name })),
    objects: vi.fn(() => [hemoglobin]),
    selections: vi.fn(() => []),
    show: vi.fn(async () => {}),
    hide: vi.fn(async () => {}),
    setColor: vi.fn(async () => {}),
    resetView: vi.fn(),
    setState: vi.fn(async () => {}),
    setAssembly: vi.fn(async () => {}),
    setUnitCell: vi.fn(async () => {}),
    select: vi.fn((name: string) => ({ name, active: true, atoms: 2, residues: 1, chains: 1 })),
    deselect: vi.fn(),
    zoom: vi.fn(),
    turn: vi.fn(),
    clip: vi.fn(),
    view: vi.fn(() => ({ motion: 'still' })),
    configure: vi.fn(async () => {}),
    // Without the type, so that tests can still read the calls to the functions above.
    ...(overrides as object),
  };
  const files = new FileShelf();
  const opened = vi.fn();
  const log: LogEntry[] = [];
  const pending: number[] = [];
  const bus = new CommandBus(fakeContext(engine, { files, background: 0x0c0a0a, opened }), {
    onLog: (entry) => log.push(entry),
    onPending: (n) => pending.push(n),
  });
  return {
    bus,
    engine,
    files,
    opened,
    pending,
    lines: () => log.map((e) => `${e.kind}: ${e.text}`),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('CommandBus', () => {
  it('logs a button’s command as the text that would do the same', async () => {
    const { bus, engine, lines } = setup();
    await bus.dispatch({ name: 'color', args: { color: 'marine', selection: 'chain A' } });
    expect(lines()).toEqual(['command: color marine, chain A']);
    expect(engine.setColor).toHaveBeenCalledWith({ kind: 'uniform', color: 0x0080ff }, 'chain A');
  });

  it('stops a script at the first command that fails', async () => {
    const { bus, engine, lines } = setup();
    expect(await bus.run('show blobs; reset')).toBe(false);
    expect(lines()).toHaveLength(2);
    expect(lines()[1]).toContain('error: Unknown representation “blobs”');
    expect(engine.resetView).not.toHaveBeenCalled();
  });

  it('runs commands one at a time, in order', async () => {
    const order: string[] = [];
    const { bus, pending } = setup({
      show: async () => {
        await new Promise((done) => setTimeout(done, 5));
        order.push('show');
      },
      resetView: () => void order.push('reset'),
    });
    await Promise.all([bus.run('show lines'), bus.run('reset')]);
    expect(order).toEqual(['show', 'reset']);
    expect(pending).toEqual([1, 2, 1, 0]);
  });

  it('replays what worked, without logging it again', async () => {
    const { bus, engine, lines } = setup();
    await bus.run('show lines');
    await bus.run('show blobs');
    const before = lines().length;
    await bus.replay([...bus.recorded()], null);
    expect(engine.show).toHaveBeenCalledTimes(2);
    expect(lines()).toHaveLength(before);
  });

  it('falls back to mmCIF, and says when an entry does not exist', async () => {
    const { bus, engine, lines } = setup();
    const get = vi.fn(async (url: string) =>
      url.endsWith('.cif') ? new Response('data_X') : new Response('', { status: 500 }),
    );
    vi.stubGlobal('fetch', get);
    expect(await bus.run('fetch 4HHB')).toBe(true);
    expect(engine.load).toHaveBeenCalledWith(
      '4hhb',
      expect.objectContaining({ format: 'mmcif' }),
      expect.any(Function),
    );

    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await bus.run('fetch 9zzz')).toBe(false);
    expect(lines().at(-1)).toContain('The PDB has no entry “9ZZZ”');
    expect(await bus.run('fetch hemo')).toBe(false);
    expect(lines().at(-1)).toContain('isn’t an ID that Heme knows');
  });

  it('fetches several entries, and remembers them', async () => {
    const { bus, engine, opened } = setup();
    vi.stubGlobal('fetch', async () => new Response('data'));
    expect(await bus.run('fetch 4HHB 1bna')).toBe(true);
    expect(engine.load.mock.calls.map(([name]) => name)).toEqual(['4hhb', '1bna']);
    expect(opened.mock.calls.map(([{ code }]) => code)).toEqual(['4hhb', '1bna']);
    expect(await bus.run('fetch 4hhb 1bna, both')).toBe(false);
    expect(await bus.run('fetch 4hhb, my copy')).toBe(true);
    expect(engine.load.mock.lastCall?.[0]).toBe('my_copy');
  });

  it('loads files that were opened', async () => {
    const { bus, engine, files, lines } = setup();
    await files.add(new File(['ATOM'], 'My model.pdb'), []);
    expect(await bus.run('load My model.pdb')).toBe(true);
    expect(engine.load.mock.lastCall?.[0]).toBe('My_model');
    expect(await bus.run('load other.pdb')).toBe(false);
    expect(lines().at(-1)).toContain('only read files that you open');
  });

  it('sets the state and assembly of the objects that have them', async () => {
    const objects: ObjectSummary[] = [
      hemoglobin,
      { ...hemoglobin, name: 'nmr', states: 10 },
      { ...hemoglobin, name: 'short', states: 3 },
      { ...hemoglobin, name: 'insulin', assemblies: [{ id: '1', form: 'dimeric' }] },
    ];
    const { bus, engine, lines } = setup({ objects: () => objects });
    await bus.run('set state, 5');
    expect(engine.setState.mock.calls).toEqual([['nmr', 5]]);
    await bus.run('set state, 2, short');
    expect(engine.setState.mock.lastCall).toEqual(['short', 2]);
    await bus.run('set assembly, 1; set assembly, off');
    expect(engine.setAssembly.mock.calls).toEqual([['insulin', '1'], ['insulin', null]]); // prettier-ignore
    expect(await bus.run('set stat, 1')).toBe(false);
    expect(lines().at(-1)).toContain('Did you mean “state”?');
    objects.length = 1;
    expect(await bus.run('set state, 1')).toBe(false);
    expect(lines().at(-1)).toContain('No object has more than one state');
  });
});

describe('looking around', () => {
  it('passes camera moves on as numbers', async () => {
    const { bus, engine } = setup();
    expect(await bus.run('turn y, 90; zoom chain A, 5; clip near, -10; clip slab, 12, all')).toBe(
      true,
    );
    expect(engine.turn).toHaveBeenCalledWith('y', 90);
    expect(engine.zoom).toHaveBeenCalledWith('chain A', 5);
    expect(engine.clip).toHaveBeenNthCalledWith(1, 'near', -10, undefined);
    expect(engine.clip).toHaveBeenNthCalledWith(2, 'slab', 12, 'all');
  });

  it.each([
    ['turn w, 90', 'There is no axis “w”'],
    ['turn y, ninety', 'angle has to be a number, not “ninety”'],
    ['clip nera, 5', 'Did you mean “near”?'],
    ['clip slab, 0', 'thicker than 0 Å'],
    ['set field_of_view, 5', 'from 15 to 90'],
    ['set orthoscopic, maybe', 'Write on or off, not “maybe”'],
    ['set mouse_selection_mode, 3', 'There is no selection mode “3”'],
    ['bg_color beige-ish', 'beige-ish'],
  ])('explains what is wrong with %s', async (command, message) => {
    const { bus, engine, lines } = setup();
    expect(await bus.run(command)).toBe(false);
    expect(lines()[1]).toContain(message);
    expect(engine.configure).not.toHaveBeenCalled();
  });

  it.each([
    ['bg_color white', { background: 0xffffff }],
    ['bg_color', { background: 0x0c0a0a }],
    ['set orthoscopic, on', { projection: 'orthographic' }],
    ['set depth_cue, 0', { fog: false }],
    ['set field_of_view, 20', { fieldOfView: 20 }],
    ['set axes, on', { axes: true }],
    ['set mouse_mode, pymol', { mouseMode: 'pymol' }],
    ['set mouse_selection_mode, 2', { granularity: 'chain' }],
    ['set mouse_selection_mode, molecules', { granularity: 'molecule' }],
    ['rock', { motion: 'rock' }],
    ['spin off', { motion: 'still' }],
  ])('%s', async (command, options) => {
    const { bus, engine } = setup();
    expect(await bus.run(command)).toBe(true);
    expect(engine.configure).toHaveBeenCalledWith(options);
  });

  it('names a selection, or calls it sele', async () => {
    const { bus, engine, lines } = setup();
    await bus.run('select site, chain A and resi 87; select chain B');
    expect(engine.select).toHaveBeenNthCalledWith(1, 'site', 'chain A and resi 87');
    expect(engine.select).toHaveBeenNthCalledWith(2, 'sele', 'chain B');
    expect(lines()[1]).toBe('output: site: 2 atoms, 1 residue, 1 chain');
  });

  it('shows and hides the unit cell', async () => {
    const { bus, engine } = setup();
    await bus.run('show cell; hide cell, 4hhb');
    expect(engine.setUnitCell).toHaveBeenNthCalledWith(1, true, '');
    expect(engine.setUnitCell).toHaveBeenNthCalledWith(2, false, '4hhb');
    expect(engine.show).not.toHaveBeenCalled();
  });
});
