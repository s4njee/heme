import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchMap, findMap, forgetMaps } from '../../src/data/density';
import {
  contourLines,
  levelAt,
  levelFrom,
  readMaps,
  sigmasAt,
} from '../../src/engine/molstar/structure/density';
import { densityNotes, densitySupport, insideContour, levelNote } from '../../src/learn/density';
import { ATOM, mapOfAtom, SAMPLES } from '../density-map';

const orders = [
  [0, 1, 2],
  [2, 0, 1],
  [1, 0, 2],
] as const;

describe('density maps', () => {
  it.each(orders)('puts the density where the atom is, with axes %d %d %d', async (...order) => {
    const [map] = await readMaps(mapOfAtom(order));
    expect(map).toMatchObject({
      kind: '2fo-fc',
      size: SAMPLES,
      mean: 0,
      sigma: 0.1,
      full: { mean: 0, sigma: 0.2 },
    });
    const sigmas = sigmasAt(map!, Float32Array.from([...ATOM, 7, 5, 4, 100, 5, 4]));
    expect(sigmas[0]).toBeCloseTo(10, 3);
    expect(sigmas[1]).toBeCloseTo(10 / Math.E, 3);
    expect(sigmas[2]).toBeNaN();

    // A Gaussian falls to half its height at √ln 2 = 0.83 Å, in every direction.
    const lines = await contourLines(map!, levelAt(map!, 5));
    expect(lines.length).toBeGreaterThan(100);
    for (let i = 0; i < lines.length; i += 3) {
      const far = Math.hypot(...ATOM.map((middle, axis) => lines[i + axis]! - middle));
      expect(Math.abs(far - Math.sqrt(Math.LN2))).toBeLessThan(0.08);
    }
  });

  it('moves the authors’ level to where it falls in a coarser map', async () => {
    const [map] = await readMaps(mapOfAtom([0, 1, 2]));
    expect(levelAt(map!, 3)).toBeCloseTo(0.3);
    expect(levelFrom(map!, 0.6)).toBeCloseTo(0.3);
  });

  it('keeps only the lines near the atoms', async () => {
    const [map] = await readMaps(mapOfAtom([0, 1, 2]));
    const all = await contourLines(map!, 0.5);
    const beside = Float32Array.from([7, 5, 4]);
    const some = await contourLines(map!, 0.5, beside, 0.8);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(all.length);
    for (let i = 0; i < some.length; i += 3) {
      expect(Math.hypot(some[i]! - 7, some[i + 1]! - 5, some[i + 2]! - 4)).toBeLessThan(0.8001);
    }
    expect(await contourLines(map!, 0.5, Float32Array.from([50, 50, 50]))).toHaveLength(0);
    expect(await contourLines(map!, 0.5, new Float32Array())).toHaveLength(0);
    expect(await contourLines(map!, 2)).toHaveLength(0);
  });

  it('tells the kinds of map apart and leaves out what it doesn’t know', async () => {
    const other = mapOfAtom([0, 1, 2], 'Fo-Fc').replace(/data_SERVER[^]*?no\n/, '');
    const maps = await readMaps(mapOfAtom([0, 1, 2]) + other);
    expect(maps.map(({ kind }) => kind)).toEqual(['2fo-fc', 'fo-fc']);
    expect(await readMaps(mapOfAtom([0, 1, 2], 'mystery'))).toEqual([]);
    await expect(readMaps('not a map')).rejects.toThrow(/can’t be read/);
  });
});

describe('finding a map', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetMaps();
  });

  const serve = (respond: (url: string) => Response | Error) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      const response = respond(url);
      if (response instanceof Error) throw response;
      return response;
    });
    return asked;
  };
  const entry = (method: string, data: string, emdb: string[] | null = null) =>
    Response.json({
      data: {
        entry: {
          exptl: [{ method }],
          rcsb_accession_info: { has_released_experimental_data: data },
          rcsb_entry_container_identifiers: { emdb_ids: emdb },
        },
      },
    });

  it('finds the map of a crystal', async () => {
    serve(() => entry('X-RAY DIFFRACTION', 'Y'));
    expect(await findMap('1MBO')).toEqual({ kind: 'x-ray', id: '1mbo', level: null });
  });

  it('finds the map of a cryo-EM entry, with the level its authors suggest', async () => {
    const respond = (level: Response | Error) => (url: string) =>
      url.includes('emdb') ? level : entry('ELECTRON MICROSCOPY', 'Y', ['EMD-11638']);
    const contour = [{ level: 1 }, { primary: true, level: 0.116 }];
    serve(respond(Response.json({ map: { contour_list: { contour } } })));
    expect(await findMap('7a4m')).toEqual({ kind: 'em', id: 'emd-11638', level: 0.116 });
    serve(respond(new Error('offline')));
    forgetMaps();
    expect(await findMap('7a4m')).toMatchObject({ id: 'emd-11638', level: null });
  });

  it('says why there is no map', async () => {
    serve(() => entry('X-RAY DIFFRACTION', 'N'));
    await expect(findMap('4hhb')).rejects.toThrow(/4HHB has no density map, because only its/);
    serve(() => entry('SOLUTION NMR', 'Y'));
    await expect(findMap('1d3z')).rejects.toThrow(/measured by NMR/);
    serve(() => Response.json({ data: { entry: null } }));
    await expect(findMap('9zzz')).rejects.toThrow(/no entry “9ZZZ”/);
    serve(() => new Error('offline'));
    await expect(findMap('1mbo')).rejects.toThrow(/Couldn’t reach the PDB/);
  });

  it('asks the second server only when the first can’t be reached', async () => {
    const source = { kind: 'x-ray', id: '1mbo', level: null } as const;
    const box = { low: [-1, 2, 3], high: [4.12345, 5, 6] } as const;
    let asked = serve(() => new Response(new Uint8Array([1, 2])));
    expect(await fetchMap(source, box)).toEqual(new Uint8Array([1, 2]));
    expect(asked).toEqual([
      'https://maps.rcsb.org/x-ray/1mbo/box/-1.000,2.000,3.000/4.123,5.000,6.000?detail=3&encoding=bcif',
    ]);

    asked = serve((url) => (url.includes('rcsb') ? new Error('down') : new Response('ok')));
    await fetchMap(source, null);
    expect(asked.map((url) => new URL(url).host)).toEqual(['maps.rcsb.org', 'www.ebi.ac.uk']);

    // What was downloaded is kept, but not a failure.
    asked = serve(() => new Error('down'));
    expect(await fetchMap(source, box)).toEqual(new Uint8Array([1, 2]));
    expect(asked).toEqual([]);
    forgetMaps();
    asked = serve(() => new Response(null, { status: 404 }));
    await expect(fetchMap(source, box)).rejects.toThrow(/has no map for 1MBO/);
    expect(asked).toHaveLength(1);
    serve(() => new Error('down'));
    await expect(fetchMap(source, box)).rejects.toThrow(/Couldn’t reach the density server/);
  });
});

describe('explaining density', () => {
  it('counts the atoms inside a contour', () => {
    expect(insideContour([1, 2, 0.1, NaN], 0.5)).toContain('2 of 3 atoms (67%) lie inside');
    expect(insideContour([NaN], 1)).toBeNull();
  });
  it('covers the map, the level and ligands, for both methods', () => {
    for (const kind of ['x-ray', 'em'] as const) {
      const titles = densityNotes(kind).map(({ title }) => title);
      expect(titles).toContain('What the level means');
      expect(titles).toContain('Is a ligand really there?');
      expect(titles.some((title) => /^What the (mesh|surface) is$/.test(title))).toBe(true);
    }
  });

  it('says what to expect at a level', () => {
    expect(levelNote('2fo-fc', 0.4)).toMatch(/noise/);
    expect(levelNote('2fo-fc', 1.2)).toMatch(/usual/);
    expect(levelNote('2fo-fc', 3)).toMatch(/clearest/);
    expect(levelNote('fo-fc', 1)).toMatch(/noise/);
    expect(levelNote('fo-fc', -3)).toMatch(/usual/);
  });

  it('judges how well a map supports some atoms', () => {
    expect(densitySupport([2, 3, 1])).toMatchObject({ verdict: 'good' });
    expect(densitySupport([2, 3, 0.2])?.text).toMatch(/^2 of 3 atoms lie in density above 1σ/);
    expect(densitySupport([2, 3, 0.2])?.verdict).toBe('partial');
    expect(densitySupport([0, 0.2, 1.4, 0])).toMatchObject({ verdict: 'poor' });
    expect(densitySupport([NaN])).toBeNull();
  });
});
