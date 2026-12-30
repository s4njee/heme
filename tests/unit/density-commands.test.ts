import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import { forgetMaps } from '../../src/data/density';
import type { DensityRequest, DensitySummary } from '../../src/engine';
import { fakeContext } from './fake-context';

const SHOWN = { name: 'density', map: '2fo-fc', entry: '1mbo', level: 1 } as DensitySummary;

function setup({ whole = false, wide = 20, map = SHOWN, light = true } = {}) {
  const engine = {
    densitySite: vi.fn(() => ({
      entry: '1mbo',
      whole,
      box: { low: [0, 0, 0], high: [wide, 10, 10] },
    })),
    showDensity: vi.fn<(request: DensityRequest) => Promise<DensitySummary[]>>(async () => [map]),
    changeDensity: vi.fn(async () => {}),
    densities: () => [map],
    densityAt: () => [2, 3, 1.5],
    zoom: vi.fn(),
    lamps: () => ({ count: 0, most: 8, light }),
  };
  const log: LogEntry[] = [];
  const bus = new CommandBus(fakeContext(engine), {
    onLog: (entry) => log.push(entry),
    onPending: () => {},
  });
  return { bus, engine, last: () => log.at(-1)?.text };
}

/** What the PDB, EMDB and the density server say. Returns the addresses that were asked. */
function serve(method: string): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (address: string | URL | Request) => {
    const url = String(address);
    asked.push(url);
    if (url.includes('graphql')) {
      const entry = {
        exptl: [{ method }],
        rcsb_accession_info: { has_released_experimental_data: 'Y' },
        rcsb_entry_container_identifiers: { emdb_ids: ['EMD-1'] },
      };
      return Response.json({ data: { entry } });
    }
    if (url.includes('emdb')) {
      return Response.json({ map: { contour_list: { contour: [{ primary: true, level: 0.5 }] } } });
    }
    return new Response(new Uint8Array([1]));
  });
  return asked;
}

describe('density commands', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetMaps();
  });

  it('download a box around the atoms, and tell how well they fit', async () => {
    const asked = serve('X-RAY DIFFRACTION');
    const { bus, engine, last } = setup();
    expect(await bus.run('density resn HEM, 1.5, 3')).toBe(true);
    expect(asked.at(-1)).toContain('/x-ray/1mbo/box/-6.000,-6.000,-6.000/26.000,16.000,16.000');
    expect(engine.showDensity.mock.lastCall![0]).toMatchObject({
      name: 'density',
      selection: 'resn HEM',
      level: 1.5,
      radius: 3,
      style: 'mesh',
    });
    expect(last()).toMatch(/^density: .*1MBO at 1.0σ\n.*3 atoms lie/s);
    expect(engine.zoom).not.toHaveBeenCalled();

    // The same atoms need no second download.
    const before = asked.length;
    await bus.run('density resn HEM, 2');
    expect(asked).toHaveLength(before);
  });

  it('show all of a cryo-EM map as a surface, at its authors’ level', async () => {
    const asked = serve('ELECTRON MICROSCOPY');
    const { bus, engine } = setup({ whole: true, map: { ...SHOWN, map: 'em', entry: 'emd-1' } });
    expect(await bus.run('density')).toBe(true);
    expect(asked.at(-1)).toContain('/em/emd-1/cell?');
    expect(engine.showDensity.mock.lastCall![0]).toMatchObject({
      usualLevel: 0.5,
      radius: null,
      style: 'surface',
    });
    expect(engine.zoom).toHaveBeenCalledWith('');
  });

  it('refuse what would mislead', async () => {
    serve('X-RAY DIFFRACTION');
    const { bus, engine, last } = setup({ wide: 200 });
    expect(await bus.run('density all')).toBe(false);
    expect(last()).toContain('Choose a chain or a ligand');
    expect(await bus.run('density all, 1, 9')).toBe(false);
    expect(last()).toContain('radius goes from');
    expect(await bus.run('isolevel density, 50')).toBe(false);
    expect(last()).toContain('level goes from');
    expect(engine.showDensity).not.toHaveBeenCalled();
    expect(await bus.run('isolevel density, 2; contour surface, 3')).toBe(true);
    expect(engine.changeDensity.mock.calls).toEqual([
      [{ level: 2 }, 'density'],
      [{ style: 'surface', radius: 3 }, undefined],
    ]);
  });

  it('say who can draw mist, only where that is needed', async () => {
    serve('X-RAY DIFFRACTION');
    const ours = setup();
    await ours.bus.run('density resn HEM, style=mist');
    expect(ours.engine.showDensity.mock.lastCall![0]).toMatchObject({ style: 'mist' });
    expect(ours.last()).not.toContain('renderer');
    const other = setup({ light: false });
    await other.bus.run('density resn HEM, style=mist');
    expect(other.last()).toMatch(/3 atoms lie.*Mist can only be seen with Heme’s own renderer/s);
    await other.bus.run('contour mist');
    expect(other.last()).toContain('Mist can only be seen');
  });
});
