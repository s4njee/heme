import { describe, expect, it, vi } from 'vitest';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import {
  findColor,
  NAMED_COLORS,
  parseColor,
  parseNewColor,
  parsePalette,
} from '../../src/commands/colors';
import { SCHEME_NAMES, SCHEMES } from '../../src/commands/schemes';
import type { CommandContext } from '../../src/commands/types';
import { DEFAULT_DRAWING, type Engine, EngineError, type Legend } from '../../src/engine';
import { fakeContext } from './fake-context';

const none = new Map<string, number>();
const ramp: Legend = { kind: 'ramp', title: 'Occupancy', colors: [1, 2], labels: ['0', '1'] };

function setup(legend = true) {
  const view = {
    setColor: vi.fn<Engine['setColor']>(async () => {}),
    configure: vi.fn(async () => {}),
    view: () => ({ legend }),
    count: () => 1,
    objects: () => [{ name: '1bna', drawing: DEFAULT_DRAWING }],
    setDrawing: vi.fn(async () => {}),
    show: vi.fn(async () => {}),
    hide: vi.fn(async () => {}),
    captureImage: vi.fn<Engine['captureImage']>(async () => ({
      image: new Blob(),
      legends: [ramp],
      light: true,
      scale: 1,
    })),
  };
  const save = vi.fn<CommandContext['save']>(async () => ({ width: 800, height: 600 }));
  const log: LogEntry[] = [];
  const bus = new CommandBus(fakeContext(view, { save }), {
    onLog: (entry) => log.push(entry),
    onPending: () => {},
  });
  /** Run a command, and return the colouring it asked for. */
  const coloring = async (command: string) => {
    view.setColor.mockClear();
    expect(await bus.run(command), log.at(-1)?.text).toBe(true);
    return view.setColor.mock.calls[0];
  };
  const fail = async (command: string) => {
    expect(await bus.run(command)).toBe(false);
    return log.at(-1)!.text;
  };
  return { bus, view, save, log, coloring, fail };
}

describe('colours', () => {
  it('have PyMOL’s names and values', () => {
    expect(parseColor('marine', none)).toBe(0x0080ff);
    expect(parseColor(' TV_Red ', none)).toBe(0xff3333);
    expect(parseColor('grey50', none)).toBe(0x808080);
    expect(parseColor('gray99', none)).toBe(0xfcfcfc);
    expect(parseColor('br0', none)).toBe(0x1a1aff);
    expect(parseColor('br9', none)).toBe(0xff1a1a);
    expect(parseColor('0x4a9ff0', none)).toBe(0x4a9ff0);
    expect(Object.keys(NAMED_COLORS).length).toBeGreaterThan(80);
  });
  it('are not found in what every object has', () => {
    expect(findColor('constructor', none)).toBeUndefined();
  });
  it('suggest the closest name', () => {
    expect(() => parseColor('marin', none)).toThrow('Did you mean “marine”?');
    expect(() => parseColor('qqqqqqqq', none)).toThrow('such as marine');
  });
  it('can be given as numbers from 0 to 1 or to 255', () => {
    expect(parseNewColor('[1.0, 0.5, 0]', none)).toBe(0xff8000);
    expect(parseNewColor('[255, 128, 0]', none)).toBe(0xff8000);
    expect(parseNewColor('(0.2 0.2 0.2)', none)).toBe(0x333333);
    for (const wrong of ['[1, 2]', '[1, 2, x]', '[-1, 0, 0]', '[300, 0, 0]']) {
      expect(() => parseNewColor(wrong, none)).toThrow('three numbers');
    }
  });
  it('make palettes, even if they have a _ themselves', () => {
    expect(parsePalette('rainbow_rev', none)).toBe('rainbow_rev');
    expect(parsePalette('blue_white_red', none)).toEqual([0x0000ff, 0xffffff, 0xff0000]);
    expect(parsePalette('blue white red', none)).toEqual([0x0000ff, 0xffffff, 0xff0000]);
    expect(parsePalette('tv_blue_tv_red', none)).toEqual([0x4d4dff, 0xff3333]);
    expect(() => parsePalette('blue', none)).toThrow('at least two colours');
    expect(() => parsePalette('blue_whit_red', none)).toThrow('Did you mean “white”?');
  });
});

describe('colour commands', () => {
  it('colour by any scheme, whatever it is called', async () => {
    const { coloring, fail } = setup();
    for (const name of SCHEME_NAMES) {
      expect(await coloring(`color by ${name}, chain A`)).toEqual([
        SCHEMES[name].coloring,
        'chain A',
      ]);
    }
    expect(await coloring('color by pLDDT')).toEqual([{ kind: 'b_factor' }, '']);
    expect(await coloring('color by secondary structure')).toEqual([{ kind: 'ss' }, '']);
    expect(await coloring('color atomic')).toEqual([{ kind: 'element', keepCarbons: false }, '']);
    expect(await fail('color by hydrophobicty')).toContain('Did you mean “hydrophobicity”?');
  });

  it('keep PyMOL’s util commands', async () => {
    const { coloring } = setup();
    expect(await coloring('util.cbc')).toEqual([{ kind: 'chain' }, '']);
    expect(await coloring('util.cnc')).toEqual([{ kind: 'element', keepCarbons: true }, '']);
    expect(await coloring('util.cbag organic')).toEqual([
      { kind: 'element', keepCarbons: false, carbon: NAMED_COLORS.carbon },
      'organic',
    ]);
    expect(await coloring('util.cbss polymer, red, , 0x123456')).toEqual([
      { kind: 'ss', colors: { helix: 0xff0000, loop: 0x123456 } },
      'polymer',
    ]);
    expect((await coloring('util.chainbow'))![0]).toMatchObject({ perChain: true });
  });

  it('read every part of spectrum', async () => {
    const { coloring, fail } = setup();
    const usual = { kind: 'spectrum', property: 'count', palette: 'rainbow', byResidue: false };
    expect(await coloring('spectrum')).toEqual([usual, '']);
    expect(await coloring('spectrum b, blue_red, chain A, 10, 50, byres=on')).toEqual([
      {
        kind: 'spectrum',
        property: 'b',
        palette: [0x0000ff, 0xff0000],
        minimum: 10,
        maximum: 50,
        byResidue: true,
      },
      'chain A',
    ]);
    expect(await coloring('spectrum plddt, selection=polymer')).toEqual([
      { ...usual, property: 'b' },
      'polymer',
    ]);
    expect(await fail('spectrum b, minimum=5, maximum=5')).toContain('less than maximum');
    expect(await fail('spectrum mass')).toContain('no property “mass”');
  });

  it('remember colours that were named', async () => {
    const { coloring, log, fail } = setup();
    await coloring('set_color Heme_Red, [0.7, 0.1, 0.15]').catch(() => {});
    expect(log.at(-1)!.text).toBe('heme_red: #b31a26');
    expect((await coloring('color heme_red'))![0]).toEqual({ kind: 'uniform', color: 0xb31a26 });
    expect((await coloring('spectrum b, white_heme_red'))![0]).toMatchObject({
      palette: [0xffffff, 0xb31a26],
    });
    expect(await fail('set_color 1st, red')).toContain('start with a letter');
  });

  it('leave a preset’s other colours when a scheme has nothing to say', async () => {
    const { bus, view } = setup();
    view.setColor.mockImplementation(async (coloring) => {
      if (coloring.kind === 'domain') throw new EngineError('nothing-to-color', 'No domains.');
    });
    expect(await bus.run('preset by_domain')).toBe(true);
    expect(view.setColor.mock.calls.map(([coloring]) => coloring.kind)).toEqual([
      'chain',
      'domain',
      'element',
      'element',
    ]);
  });
});

describe('png', () => {
  it('saves the legend unless it is off, and takes a background', async () => {
    const { bus, view, save, log } = setup();
    await bus.run('png figure');
    expect(view.captureImage).toHaveBeenLastCalledWith({});
    expect(save).toHaveBeenLastCalledWith(
      'figure.png',
      expect.objectContaining({ legends: [ramp] }),
    );
    expect(log.at(-1)!.text).toBe('Saved figure.png, 800 × 600 pixels.');
    await bus.run('png figure.PNG, black, off');
    expect(view.captureImage).toHaveBeenLastCalledWith({ background: 0x000000 });
    expect(save).toHaveBeenLastCalledWith('figure.png', expect.objectContaining({ legends: [] }));
    const off = setup(false);
    await off.bus.run('png figure');
    expect(off.save.mock.calls[0]![1]).toMatchObject({ legends: [] });
  });
  it('takes a size, also from ray, and is not repeated after a restart', async () => {
    const { bus, view, fail } = setup();
    const asked = () => view.captureImage.mock.lastCall![0];
    await bus.run('png figure.png, 1200, 900, white');
    expect(asked()).toEqual({ width: 1200, height: 900, background: 0xffffff });
    await bus.run('png figure.png, 8cm, dpi=254');
    expect(asked()).toEqual({ width: 800 });
    await bus.run('ray 640, 480; png a; png b');
    expect(view.captureImage.mock.calls.slice(-2).map(([options]) => options)).toEqual([
      { width: 640, height: 480, shadows: true },
      {},
    ]);
    expect(await fail('png figure.png, 3')).toContain('at least 16 pixels');
    await bus.run('color red; png figure');
    expect(bus.history.map(({ name }) => name)).toEqual(['color']);
  });
});
