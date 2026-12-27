import { describe, expect, it, vi } from 'vitest';
import { captionOf } from '../../src/analysis/caption';
import { citationsOf, formatCitation } from '../../src/analysis/citation';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import type { CommandContext, StoredScene } from '../../src/commands/types';
import type {
  AppearanceLayer,
  CameraView,
  Citation,
  Engine,
  FilmOptions,
  ObjectSummary,
} from '../../src/engine';
import { DEFAULT_SHADING, finishOf } from '../../src/engine/molstar/render/finish';
import { between, turned } from '../../src/engine/molstar/render/flight';
import { originOf, originOfPdb } from '../../src/engine/molstar/structure/origin';
import { MovieError } from '../../src/media/encoder';
import { fakeContext } from './fake-context';
import { loadModels } from './load-fixture';

const FERMI: Citation = {
  authors: ['Fermi, G.', 'Perutz, M.F.'],
  title: 'The crystal structure of human deoxyhaemoglobin',
  journal: 'J.Mol.Biol.',
  year: 1984,
  volume: '175',
  pages: '159–174',
  doi: '10.1016/0022-2836(84)90472-8',
  pubmed: '6726807',
};
const HEMOGLOBIN = {
  name: '4hhb',
  title: 'Human deoxyhaemoglobin',
  predicted: false,
  experiment: { method: 'X-ray', resolution: 1.74 },
  parts: [{ parts: [{ kind: 'polymer', label: 'Protein' }] }],
} as unknown as ObjectSummary;
const layer = (more: Partial<AppearanceLayer>): AppearanceLayer => ({
  representation: 'cartoon',
  polymer: 'none',
  residues: [],
  ligands: [],
  waters: false,
  colorings: [],
  ...more,
});

describe('citations', () => {
  it('are written as journals do', () => {
    expect(formatCitation(FERMI)).toBe(
      'Fermi, G., Perutz, M.F. (1984) The crystal structure of human deoxyhaemoglobin. J.Mol.Biol. 175, 159–174. https://doi.org/10.1016/0022-2836(84)90472-8',
    );
    expect(formatCitation({ ...FERMI, doi: '', volume: '', pages: '', year: null })).toBe(
      'Fermi, G., Perutz, M.F. The crystal structure of human deoxyhaemoglobin. J.Mol.Biol. https://pubmed.ncbi.nlm.nih.gov/6726807',
    );
    const authors = Array.from({ length: 14 }, (_, i) => `Author${i}, A.`);
    expect(formatCitation({ ...FERMI, authors })).toContain('Author9, A., et al. (1984)');
  });

  it('name the entry and the viewer, each once', () => {
    const structure = { object: HEMOGLOBIN, origin: { pdb: '4HHB', citation: FERMI } };
    const lines = citationsOf([structure, structure]);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('PDB entry 4HHB. https://doi.org/10.2210/pdb4hhb/pdb');
    expect(lines[2]).toContain('Mol* Viewer');
  });

  it('know what to say about models, entries without an article, and files', () => {
    const nothing = { pdb: '', citation: null };
    const predicted = { object: { name: 'p01308', predicted: true }, origin: nothing };
    expect(citationsOf([predicted])[0]).toContain('AlphaFold');
    const unpublished = { object: HEMOGLOBIN, origin: { pdb: '1ABC', citation: null } };
    expect(citationsOf([unpublished])[0]).toContain('no article');
    const file = { object: { name: 'mine', predicted: false }, origin: nothing };
    expect(citationsOf([file])[0]).toBe('mine: its file doesn’t say where it is from.');
  });

  it('are read from mmCIF and PDB files', async () => {
    const [model] = await loadModels('4hhb');
    const { pdb, citation } = originOf(model!);
    expect(pdb).toBe('4HHB');
    expect(citation).toMatchObject({ year: 1984, volume: '175', pages: '159–174' });
    expect(citation!.authors[0]).toBe('Fermi, G.');
    const file = [
      'HEADER    OXYGEN TRANSPORT                        07-MAR-84   4HHB              ',
      'JRNL        AUTH   G.FERMI,M.F.PERUTZ,B.SHAANAN,R.FOURME                        ',
      'JRNL        TITL   THE CRYSTAL STRUCTURE OF HUMAN DEOXYHAEMOGLOBIN AT 1.74 A    ',
      'JRNL        TITL 2 RESOLUTION                                                   ',
      'JRNL        REF    J.MOL.BIOL.                   V. 175   159 1984              ',
      'JRNL        DOI    10.1016/0022-2836(84)90472-8                                 ',
    ].join('\n');
    const read = originOfPdb(file);
    expect(read.pdb).toBe('4HHB');
    expect(read.citation).toMatchObject({ year: 1984, volume: '175', doi: FERMI.doi });
    expect(originOfPdb('ATOM')).toEqual({ pdb: '', citation: null });
  });
});

describe('captions', () => {
  it('say what is shown, how, and what the colours mean', () => {
    const layers = [
      layer({
        polymer: 'all',
        colorings: [{ kind: 'chain' }, { kind: 'element', keepCarbons: false }],
      }),
      layer({
        ...{ representation: 'sticks', polymer: 'some', residues: ['HIS 87', 'HIS 58'] },
        ...{ ligands: ['HEM'], colorings: [{ kind: 'element', keepCarbons: false }] },
      }),
    ];
    const text = captionOf({
      objects: [{ object: HEMOGLOBIN, origin: { pdb: '4HHB', citation: null }, layers }],
      interactions: [],
      measurements: [],
    });
    expect(text).toBe(
      'Human deoxyhaemoglobin (PDB 4HHB, X-ray, 1.74 Å). The protein is shown as a cartoon coloured by chain and His87, His58 and HEM as sticks coloured by element. Drawn with Heme and Mol* (Sehnal et al., 2021).',
    );
  });

  it('name each of several structures', () => {
    const [mine, other] = [layer({ polymer: 'all' }), layer({ ligands: ['CA', 'ZN'] })];
    const none = { pdb: '', citation: null };
    const text = captionOf({
      objects: [
        { object: HEMOGLOBIN, origin: { pdb: '4HHB', citation: null }, layers: [mine] },
        { object: { ...HEMOGLOBIN, name: 'b' }, origin: none, layers: [other] },
      ],
      interactions: [],
      measurements: [],
    });
    expect(text).toContain('In 4HHB, the protein is shown as a cartoon.');
    expect(text).toContain('In b, CA and ZN are shown as a cartoon.');
  });
});

describe('the camera of movies', () => {
  const view = (position: CameraView['position'], up: CameraView['up']): CameraView => ({
    ...{ position, up, target: [0, 0, 0], radius: 10, clipping: null },
  });
  const [front, side] = [view([0, 0, 50], [0, 1, 0]), view([50, 0, 0], [0, 1, 0])];

  it('comes back to where it was after a whole turn', () => {
    const quarter = turned(front, 90);
    expect(Math.abs(quarter.position[0])).toBeCloseTo(50, 5);
    turned(front, 360).position.forEach((x, i) => expect(x).toBeCloseTo(front.position[i]!, 5));
  });

  it('goes around things and not through them', () => {
    const halfway = between(front, side, 0.5, 30);
    expect(Math.hypot(...halfway.position)).toBeCloseTo(50, 4);
    expect(halfway.position[0]).toBeCloseTo(halfway.position[2], 4);
    expect(between(front, side, 0, 30)).toBe(front);
    expect(between(front, side, 1, 30)).toBe(side);
  });

  it('opens and closes the clipping planes on the way', () => {
    const cut = { ...side, clipping: { near: 10, far: 10 } };
    expect(between(front, cut, 0.5, 30).clipping).toEqual({ near: 20, far: 20 });
  });
});

describe('gloss', () => {
  it('goes from matte to sharp', () => {
    const shading = { ...DEFAULT_SHADING, background: 0 };
    expect(finishOf(shading).roughness).toBe(1);
    const dull = finishOf({ ...shading, specular: 1, shininess: 10 }).roughness;
    const sharp = finishOf({ ...shading, specular: 1, shininess: 100 }).roughness;
    expect(sharp).toBeLessThan(dull);
  });
});

function setup(more: Partial<CommandContext> = {}) {
  const film = vi.fn<Engine['film']>(async () => {});
  const captureImage = vi.fn<Engine['captureImage']>(async () => ({
    ...{ image: new Blob(), legends: [], light: false, scale: 1 },
  }));
  const configure = vi.fn(async () => {});
  const engine = {
    ...{ film, captureImage, configure },
    objects: () => [{ ...HEMOGLOBIN, enabled: true }],
    view: () => ({ legend: true }),
    appearance: () => [layer({ polymer: 'all' })],
    origin: () => ({ pdb: '4HHB', citation: FERMI }),
  };
  const save = vi.fn<CommandContext['save']>(async () => ({ width: 1, height: 1 }));
  const download = vi.fn<CommandContext['download']>();
  const encoder = {
    add: vi.fn(async () => {}),
    finish: async () => new Blob(['x']),
    close: vi.fn(),
  };
  const createEncoder = vi.fn<CommandContext['createEncoder']>(async () => encoder);
  const context = fakeContext(engine, { save, download, createEncoder, ...more });
  const log: LogEntry[] = [];
  const bus = new CommandBus(context, { onLog: (entry) => log.push(entry), onPending: () => {} });
  return {
    ...{ bus, context, film, captureImage, configure, save, download, createEncoder, encoder },
    last: () => log.at(-1)!.text,
    shot: () => film.mock.calls.at(-1)![0].shot,
  };
}

describe('png', () => {
  it('knows centimetres, resolution and no background', async () => {
    const { bus, captureImage, save, last } = setup();
    await bus.run('png a.png, 8.9cm, , transparent, dpi=600');
    expect(captureImage).toHaveBeenLastCalledWith({ width: 2102, background: 'transparent' });
    expect(save.mock.calls[0]![2]).toBe(600);
    await bus.run('png a, 5cm');
    expect(save.mock.calls[1]![2]).toBe(300);
    await bus.run('png a, 800, 600');
    expect(save.mock.calls[2]).toHaveLength(2);
    expect(await bus.run('png a, 5cm, dpi=5')).toBe(false);
    expect(last()).toBe('dpi goes from 30 to 2400.');
  });
});

describe('movie', () => {
  const scenes = (count: number) =>
    new Map(
      Array.from({ length: count }, (_, i) => [
        `s${i}`,
        { snapshot: {}, picture: '' } as unknown as StoredScene,
      ]),
    );

  it('has sensible sizes and lengths for each format', async () => {
    const { bus, createEncoder, shot, last } = setup();
    await bus.run('movie a.mp4');
    expect(createEncoder).toHaveBeenLastCalledWith('mp4', {
      ...{ width: 1280, height: 720, frameRate: 30 },
    });
    expect(shot()).toEqual({ kind: 'turntable', seconds: 8, degrees: 360 });
    await bus.run('movie a.gif, rock, 3, 301');
    expect(createEncoder).toHaveBeenLastCalledWith('gif', {
      ...{ width: 302, height: 270, frameRate: 20 },
    });
    expect(shot()).toEqual({ kind: 'rock', seconds: 3, degrees: 20 });
    for (const [command, problem] of [
      ['movie a.avi', /has to end in/],
      ['movie a.gif, width=1000', /at most 640/],
      ['movie a.mp4, turntable, 500', /seconds goes from/],
      ['movie a.mp4, fps=100', /fps goes from/],
      ['movie a.mp4, scenes', /at least two scenes/],
    ] as const) {
      expect(await bus.run(command)).toBe(false);
      expect(last()).toMatch(problem);
    }
  });

  it('rests half as long at scenes as it takes to get there', async () => {
    const { bus, shot } = setup({ scenes: scenes(3) });
    await bus.run('movie a.webm, scenes');
    expect(shot()).toMatchObject({ kind: 'scenes', seconds: 2, hold: 1 });
  });

  it('can be stopped, and then saves nothing', async () => {
    const { bus, context, film, download, encoder, last } = setup();
    film.mockImplementationOnce(async ({ signal }: FilmOptions) => {
      context.notes.filming!.abort();
      signal.throwIfAborted();
    });
    expect(await bus.run('movie a.gif')).toBe(false);
    expect(last()).toBe('Stopped. No movie was saved.');
    expect(encoder.close).toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(context.notes.filming).toBeNull();
  });

  it('says so when the browser can’t write the format', async () => {
    const createEncoder = async () => Promise.reject(new MovieError('Not here. Use .gif.'));
    const { bus, last } = setup({ createEncoder });
    expect(await bus.run('movie a.mp4')).toBe(false);
    expect(last()).toBe('Not here. Use .gif.');
  });
});

describe('looks and texts', () => {
  it('change light and lines', async () => {
    const { bus, configure } = setup();
    await bus.run('lighting glossy');
    expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ specular: 1 }));
    await bus.run('set ray_trace_mode, 2');
    expect(configure).toHaveBeenLastCalledWith({ look: 'lines' });
    expect(await bus.run('set ray_trace_mode, 7')).toBe(false);
  });

  it('are written into the log', async () => {
    const { bus, last } = setup();
    await bus.run('caption');
    expect(last()).toContain('(PDB 4HHB, X-ray, 1.74 Å). The protein is shown as a cartoon.');
    await bus.run('cite');
    expect(last()).toContain('10.2210/pdb4hhb/pdb');
  });
});
