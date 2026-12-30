import { describe, expect, it, vi } from 'vitest';
import { fromLink } from '../../src/session/format';
import { CommandBus, type HistoryState, type LogEntry } from '../../src/commands/bus';
import { parseCommand, readScript } from '../../src/commands/parser';
import { FileShelf } from '../../src/data/files';
import { type CameraView, EngineError, type Snapshot } from '../../src/engine';
import { type FakeContext, fakeContext } from './fake-context';

/** An engine whose whole state is the last thing that was shown, and where the camera is. */
function setup(more: Partial<FakeContext> = {}) {
  const state = { shown: 'nothing', camera: 0 };
  const held = new Set<Snapshot>();
  const engine = {
    objects: () => [{ name: '4hhb', states: 1 }],
    show: vi.fn(async (what: string) => {
      if (what === 'mesh') throw new EngineError('cannot-export', 'No mesh today.');
      state.shown = what;
    }),
    zoom: vi.fn(() => void state.camera++),
    count: () => 3,
    list: () => ['CA', 'CB'],
    snapshot: () => {
      const scene = { ...state } as unknown as Snapshot;
      held.add(scene);
      return scene;
    },
    release: (scene: Snapshot) => void held.delete(scene),
    restore: vi.fn(async (scene: Snapshot, { camera }: { camera: boolean }) => {
      const { shown, camera: at } = scene as unknown as typeof state;
      state.shown = shown;
      if (camera) state.camera = at;
    }),
    recall: vi.fn(async (scene: Snapshot) => void Object.assign(state, scene)),
    getView: () => ({
      ...{ position: [0, 0, state.camera], target: [0, 0, 0], up: [0, 1, 0] },
      ...{ radius: 1, clipping: null },
    }),
    setView: ({ position }: CameraView) => void (state.camera = position[2]),
    view: () => ({ mouseMode: 'pymol', sequence: true }),
    configure: vi.fn(async () => {}),
    captureImage: vi.fn(async () => ({})),
    lamps: vi.fn(() => ({ count: 0, most: 8, light: true })),
  };
  const files = new FileShelf();
  const download = vi.fn();
  const log: LogEntry[] = [];
  let steps: HistoryState = { undo: null, redo: null };
  const context = fakeContext(engine, { files, download, ...more });
  const bus = new CommandBus(context, {
    onLog: (entry) => log.push(entry),
    onPending: () => {},
    onHistory: (next) => (steps = next),
  });
  return {
    ...{ bus, state, held, context, engine, files, download },
    steps: () => steps,
    last: () => log.at(-1)!.text,
    lines: () => log.map(({ kind, text }) => `${kind}: ${text}`),
  };
}

describe('undo', () => {
  it('takes back commands and does them again', async () => {
    const { bus, state, steps, last } = setup();
    await bus.run('show sticks; show spheres');
    expect(steps()).toEqual({ undo: 'show spheres', redo: null });
    await bus.run('undo');
    expect(state.shown).toBe('sticks');
    expect(last()).toBe('Took back show spheres');
    expect(steps()).toEqual({ undo: 'show sticks', redo: 'show spheres' });
    await bus.run('undo');
    expect(state.shown).toBe('nothing');
    expect(await bus.run('undo')).toBe(false);
    expect(last()).toBe('There is nothing to undo.');
    await bus.run('redo 2');
    expect(state.shown).toBe('spheres');
    expect(await bus.run('redo')).toBe(false);
  });
  it('leaves the camera where hands put it, unless the command moved it', async () => {
    const { bus, state } = setup();
    await bus.run('show sticks');
    state.camera = 70;
    await bus.run('undo');
    expect(state.camera).toBe(70);
    await bus.run('zoom');
    expect(state.camera).toBe(71);
    await bus.run('undo');
    expect(state.camera).toBe(70);
  });
  it('covers names of colours, and forgets what comes after', async () => {
    const { bus, context, steps } = setup();
    await bus.run('set_color mine, [1, 0, 0]');
    expect(context.colors.has('mine')).toBe(true);
    await bus.run('undo');
    expect(context.colors.has('mine')).toBe(false);
    await bus.run('show lines');
    expect(steps().redo).toBeNull();
  });
  it('has no step for questions and mistakes, and lets go of what it doesn’t need', async () => {
    const { bus, steps, held } = setup();
    await bus.run('count_atoms');
    await bus.run('show mesh');
    expect(steps().undo).toBeNull();
    expect(held.size).toBe(0);
    for (let i = 0; i < 60; i++) await bus.run('show sticks');
    // Besides those of undo, how it all began is kept.
    expect(held.size).toBe(51);
    expect(await bus.run('undo 50')).toBe(true);
    expect(await bus.run('undo')).toBe(false);
  });
});

describe('scripts', () => {
  const script = [
    '# A figure',
    'show sticks # not lines',
    'show \\',
    '  spheres; show mesh',
    'color #ff0000x',
    'show lines',
  ].join('\n');

  it('know the line of each command', () => {
    expect(readScript(script)).toEqual([
      { line: 2, text: 'show sticks' },
      { line: 3, text: 'show spheres' },
      { line: 3, text: 'show mesh' },
      { line: 5, text: 'color' },
      { line: 6, text: 'show lines' },
    ]);
  });
  it('stop at a mistake, or go on', async () => {
    const { bus, state, lines, last } = setup();
    expect(await bus.runScript(script, { keepGoing: false })).toBe(false);
    expect(lines()).toContain('error: Line 3: No mesh today.');
    expect(last()).toBe('The script stopped at line 3. 2 commands after it didn’t run.');
    expect(state.shown).toBe('spheres');
    expect(await bus.runScript(script, { keepGoing: true })).toBe(true);
    expect(last()).toBe('Ran 5 commands, of which 2 failed.');
    expect(state.shown).toBe('lines');
  });
  it('run from files that were opened, but not themselves', async () => {
    const { bus, files, state, last, lines } = setup();
    await files.addScript(new File(['show ribbon'], 'one.pml'));
    await files.addScript(new File(['@two.pml'], 'two.pml'));
    await bus.run('@one.pml');
    expect(state.shown).toBe('ribbon');
    expect(last()).toBe('Ran 1 command.');
    expect(await bus.run('run two.pml')).toBe(false);
    expect(lines().join()).toContain('run each other without an end');
    expect(await bus.run('run three.pml')).toBe(false);
    expect(last()).toContain('Drag “three.pml” onto the window');
  });
  it('are saved without what was taken back', async () => {
    const { bus, download } = setup();
    await bus.run('show sticks; show spheres; undo; count_atoms; show lines, chain A');
    await bus.run('save figure.pml');
    const [name, text] = download.mock.calls[0]!;
    expect(name).toBe('figure.pml');
    expect(readScript(text).map((one) => one.text)).toEqual(['show sticks', 'show lines, chain A']);
  });
  it('refuse Python once', async () => {
    const { bus, lines } = setup();
    await bus.runScript('python\nx = 1\ny = 2\npython end\nshow lines', { keepGoing: true });
    expect(lines().filter((line) => line.startsWith('error'))).toHaveLength(1);
  });
});

describe('scenes and views', () => {
  it('are stored, shown, stepped through and deleted', async () => {
    const { bus, state, last, held } = setup();
    await bus.run('show sticks; scene new, store; show spheres; scene new, store; show lines');
    await bus.run('scene 001');
    expect(state.shown).toBe('sticks');
    await bus.run('scene next');
    expect(state.shown).toBe('spheres');
    await bus.run('scene next');
    expect(state.shown).toBe('sticks');
    await bus.run('scene 001, rename, start; scene');
    expect(last()).toBe('Scenes: start, 002');
    expect(await bus.run('scene stat')).toBe(false);
    expect(last()).toContain('Did you mean “start”?');
    await bus.run('scene start, clear; scene');
    expect(last()).toBe('Scenes: 002');
    // Only the steps of undo hold on to anything.
    expect(held.size).toBe(bus.history.length);
  });
  it('are back after undo', async () => {
    const { bus, last } = setup();
    await bus.run('scene a, store; scene a, delete; undo; scene');
    expect(last()).toBe('Scenes: a');
  });
});

describe('scenes', () => {
  it('keep their place when others move', async () => {
    const { bus, last } = setup();
    await bus.run('scene s1, store; scene s2, store; scene s3, store; scene s4, store');
    await bus.run('scene_order s4 s2; scene');
    expect(last()).toBe('Scenes: s1, s4, s2, s3');
    await bus.run('scene_order s4, location=top; scene');
    expect(last()).toBe('Scenes: s4, s1, s2, s3');
    await bus.run('scene_order s4 s1, location=bottom; scene');
    expect(last()).toBe('Scenes: s2, s3, s4, s1');
    await bus.run('scene_order *, on; scene');
    expect(last()).toBe('Scenes: s1, s2, s3, s4');
    expect(await bus.run('scene_order s1 x')).toBe(false);
  });
  it('have a picture, and do without if there is none', async () => {
    const thumbnail = async () => 'data:image/webp;base64,AAAA';
    const { bus, context, engine } = setup({ thumbnail });
    await bus.run('scene a, store');
    expect(context.scenes.get('a')!.picture).toBe('data:image/webp;base64,AAAA');
    engine.captureImage.mockRejectedValueOnce(new Error('No.'));
    expect(await bus.run('scene a, store')).toBe(true);
    expect(context.scenes.get('a')!.picture).toBe('');
  });
});

describe('sessions', () => {
  const camera = (z: number): CameraView => ({
    ...{ position: [0, 0, z], target: [0, 0, 0], up: [0, 1, 0] },
    ...{ radius: 1, clipping: null },
  });
  const session = [
    { command: parseCommand('show spheres') },
    { command: parseCommand('scene a, store'), from: camera(40) },
    { command: parseCommand('show lines') },
  ];

  it('know where the camera was for a scene, and nothing about it for the rest', async () => {
    const { bus, state } = setup();
    await bus.run('show sticks');
    state.camera = 12;
    await bus.run('scene a, store; scene a');
    expect(bus.recorded().map(({ from }) => from?.position[2])).toEqual([undefined, 12, undefined]);
  });

  it('open command by command when nothing is there', async () => {
    const { bus, state, steps, context, last } = setup();
    expect(await bus.open('a.heme', session, camera(70))).toBe(true);
    expect(last()).toBe('Opened a.heme, from 3 commands.');
    expect(state).toEqual({ shown: 'lines', camera: 70 });
    expect(context.scenes.get('a')!.snapshot).toEqual({ shown: 'spheres', camera: 40 });
    expect(steps().undo).toBe('show lines');
    expect(bus.recorded()).toEqual(session);
  });

  it('open in one step when something is, which undo takes back whole', async () => {
    const { bus, state, steps, context } = setup();
    await bus.run('show sticks; scene old, store');
    state.camera = 5;
    await bus.open('a.heme', session, camera(70));
    expect([...context.scenes.keys()]).toEqual(['a']);
    expect(steps().undo).toBe('open a.heme');
    // What came before is no longer part of it.
    expect(bus.recorded()).toEqual(session);
    await bus.run('undo');
    expect(state).toEqual({ shown: 'sticks', camera: 5 });
    expect([...context.scenes.keys()]).toEqual(['old']);
    expect(bus.history).toHaveLength(2);
    await bus.run('redo');
    expect(state).toEqual({ shown: 'lines', camera: 70 });
    expect([...context.scenes.keys()]).toEqual(['a']);
  });

  it('go on after a mistake, and say what is missing', async () => {
    const { bus, state, lines, last } = setup();
    const broken = [{ command: parseCommand('show mesh') }, ...session];
    expect(await bus.open('a.heme', broken, null)).toBe(false);
    expect(lines()).toContain('error: show mesh: No mesh today.');
    expect(last()).toBe('Opened a.heme. Of 4 commands, 1 failed, so something is missing.');
    expect(state.shown).toBe('lines');
  });

  it('start over with reinitialize, but keep habits', async () => {
    const { bus, state, context, engine } = setup();
    await bus.run('show sticks; scene a, store; set_color mine, [1, 0, 0]; reinitialize');
    expect(state.shown).toBe('nothing');
    expect([context.scenes.size, context.colors.size]).toEqual([0, 0]);
    expect(engine.configure).toHaveBeenLastCalledWith({ mouseMode: 'pymol', sequence: true });
    expect(bus.recorded()).toEqual([]);
    await bus.run('undo');
    expect(state.shown).toBe('sticks');
    expect(bus.recorded()).toHaveLength(3);
  });

  it('are shared as a link, unless that is too much', async () => {
    const copied: string[] = [];
    const copyText = vi.fn(async (text: string) => copied.push(text) > 0);
    const { bus, last, engine } = setup({ copyText });
    expect(await bus.run('share')).toBe(false);
    expect(last()).toBe('There is nothing to share yet.');
    await bus.run('show sticks');
    await bus.run('share');
    expect(copied[0]).toMatch(/^https:\/\/heme\.test\/#s=/);
    const texts = async (link: string) =>
      (await fromLink(new URL(link))).commands.map(({ text }) => text);
    expect(await texts(copied[0]!)).toEqual(['show sticks']);
    // Mol* shows no lamps and no lens, so whoever opens the link shouldn't see any.
    engine.lamps.mockReturnValueOnce({ count: 0, most: 8, light: false });
    await bus.run('share');
    expect(await texts(copied[1]!)).toEqual(['lamp off', 'lens off', 'show sticks']);
    // It has to be somewhere if the browser doesn't let it be copied.
    copyText.mockResolvedValueOnce(false);
    await bus.run('share');
    expect(last()).toContain(copied[0]);

    const noise = Array.from({ length: 1500 }, (_, i) => Math.round(1e8 * Math.abs(Math.sin(i))));
    await bus.run(`show sticks, resi ${noise.join('+')}`);
    expect(await bus.run('share')).toBe(false);
    expect(last()).toMatch(/too much for a link.*save session\.heme/);
  });
});

describe('help', () => {
  it('knows commands, settings and what PyMOL has besides', async () => {
    const { bus, last } = setup();
    await bus.run('help distance');
    expect(last()).toContain('distance');
    expect(last()).toContain('cutoff');
    await bus.run('help stick_radius');
    expect(last()).toContain('is a setting');
    expect(await bus.run('help isomesh')).toBe(false);
    expect(last()).toContain('PyMOL command that Heme doesn’t have');
  });
});

describe('arguments', () => {
  it('of iterate can have commas', async () => {
    const { bus, last } = setup();
    await bus.run('iterate name CA, print(resn, resi)');
    expect(last()).toBe('CA\nCB\n… and 1 more atom');
    expect(await bus.run('iterate all, b = 3')).toBe(false);
    expect(last()).toContain('not change');
  });
  it('that only PyMOL needs are ignored', () => {
    expect(parseCommand('fetch 4hhb, async=0, quiet=1').args).toEqual({ code: '4hhb' });
  });
});
