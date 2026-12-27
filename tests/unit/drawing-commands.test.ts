import { describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../src/commands/bus';
import { applyPreset, PRESET_NAMES } from '../../src/commands/presets';
import { DEFAULT_DRAWING, type DrawingOptions, type Engine } from '../../src/engine';
import { selectIn, loadFixture } from './load-fixture';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { fakeContext } from './fake-context';

function setup(objects = [{ name: '4ins', alternates: ['A', 'B'], drawing: DEFAULT_DRAWING }]) {
  const engine = {
    objects: () => objects,
    show: vi.fn<Engine['show']>(async () => {}),
    hide: vi.fn<Engine['hide']>(async () => {}),
    setDrawing: vi.fn<Engine['setDrawing']>(async () => {}),
    setColor: vi.fn(async () => {}),
    count: vi.fn(() => 1),
  };
  const lines: string[] = [];
  const bus = new CommandBus(fakeContext(engine), {
    onLog: ({ text }) => lines.push(text),
    onPending: () => {},
  });
  return { bus, engine, lines };
}

describe('names of representations', () => {
  it.each([
    ['stick', 'sticks'],
    ['cart', 'cartoon'],
    ['Sph', 'spheres'],
    ['surf', 'surface'],
    ['ball-and-stick', 'ball_and_stick'],
    ['ball and stick', 'ball_and_stick'],
    ['nonbonded', 'nb_spheres'],
    ['nb', 'nb_spheres'],
    ['dot', 'dots'],
  ])('%s is %s', async (text, representation) => {
    const { bus, engine } = setup();
    expect(await bus.run(`show ${text}`)).toBe(true);
    expect(engine.show).toHaveBeenCalledWith(representation, '');
  });

  it('asks for more when a beginning fits several', async () => {
    const { bus, lines } = setup();
    expect(await bus.run('show s')).toBe(false);
    expect(lines.at(-1)).toContain('could be sticks or spheres or surface');
  });
});

describe('settings of representations', () => {
  it.each([
    ['set stick_radius, 0.1', { stickRadius: 0.1 }],
    ['set sphere_scale, 0.25', { sphereScale: 0.25 }],
    ['set transparency, 0.5', { surfaceTransparency: 0.5 }],
    ['set cartoon_transparency, 0.5', { cartoonTransparency: 0.5 }],
    ['set valence, off', { bondOrders: false }],
    ['set cartoon_fancy_helices, 1', { helices: 'fancy' }],
    ['set cartoon_cylindrical_helices, on', { helices: 'cylinders' }],
    ['set surface_solvent, on', { surfaceShape: 'accessible' }],
    ['set surface_shape, gaussian', { surfaceShape: 'gaussian' }],
    ['set hydrogens, polar', { hydrogens: 'polar' }],
    ['set hydrogens, off', { hydrogens: 'none' }],
    ['set altloc, b', { alternate: 'B' }],
    ['set altloc, all', { alternate: 'all' }],
    ['cartoon putty', { cartoonStyle: 'putty' }],
  ])('%s', async (command, change) => {
    const { bus, engine } = setup();
    expect(await bus.run(command)).toBe(true);
    expect(engine.setDrawing).toHaveBeenCalledWith(change, undefined);
    expect(await bus.run(`${command}, 4INS`)).toBe(true);
    expect(engine.setDrawing).toHaveBeenLastCalledWith(change, '4ins');
  });

  it.each([
    ['set transparency, 2', 'transparency goes from 0 to 1.'],
    ['set stick_radius, thick', 'stick_radius has to be a number'],
    ['set altloc, C', 'There is no alternate location “C”. Use A, B or all.'],
    ['set surface_shape, round', 'There is no surface shape “round”'],
    ['set transparency, 0.5, chain A', 'whole objects, not selections'],
    ['cartoon arrow', 'Use automatic, tube or putty'],
    ['preset prety', 'Did you mean “pretty”?'],
    ['preset pretty, nothing', 'There is no object called “nothing”'],
  ])('explains what is wrong with %s', async (command, message) => {
    const { bus, engine, lines } = setup();
    expect(await bus.run(command)).toBe(false);
    expect(lines.at(-1)).toContain(message);
    expect(engine.setDrawing).not.toHaveBeenCalled();
  });
});

describe('presets', () => {
  it('can be written as in PyMOL', async () => {
    const { bus, engine } = setup();
    expect(await bus.run('preset.simple 4ins')).toBe(true);
    expect(engine.show).toHaveBeenCalledWith('ribbon', '4ins and (polymer)');
    expect(await bus.run('preset ligand sites')).toBe(true);
    expect(engine.setDrawing.mock.lastCall?.[1]).toBe('4ins');
  });

  it('keep the choice of hydrogens and alternate locations', async () => {
    const drawing: DrawingOptions = {
      ...DEFAULT_DRAWING,
      alternate: 'B',
      hydrogens: 'none',
      stickRadius: 0.4,
    };
    const { engine } = setup([{ name: '4ins', alternates: [], drawing }]);
    await applyPreset(engine as unknown as Engine, 'default', '4ins');
    expect(engine.setDrawing).toHaveBeenCalledWith(
      { ...DEFAULT_DRAWING, alternate: 'B', hydrogens: 'none' },
      '4ins',
    );
  });

  it('show every ligand and ion, and use only selections that Heme understands', async () => {
    const structure = await loadFixture('4hhb');
    for (const name of PRESET_NAMES) {
      const { engine } = setup([{ name: '4hhb', alternates: [], drawing: DEFAULT_DRAWING }]);
      await applyPreset(engine as unknown as Engine, name, '4hhb');
      const shown = engine.show.mock.calls.map(([, selection]) => selectIn(structure, selection));
      const all = shown.reduce((a, b) => Atoms.union(a, b));
      const rest = Atoms.subtract(selectIn(structure, 'not solvent'), all);
      expect(Atoms.size(rest), name).toBe(0);
      for (const [, selection] of engine.hide.mock.calls) selectIn(structure, selection);
    }
  });
});
