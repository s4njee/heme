import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEntry, identify } from '../../src/data/entries';
import { describeFile, FileShelf } from '../../src/data/files';
import { searchEntries } from '../../src/data/search';
import { parseSelection } from '../../src/selection/parser';
import { objectName } from '../../src/selection/names';
import { codesInLink } from '../../src/state/link';
import { sentenceCase } from '../../src/util/text';

afterEach(() => vi.unstubAllGlobals());

const text = (data: Uint8Array) => new TextDecoder().decode(data);

describe('IDs', () => {
  it.each([
    ['4hhb', 'pdb', '4HHB'],
    [' 1BNA ', 'pdb', '1BNA'],
    ['pdb_00004hhb', 'pdb', 'pdb_00004hhb'],
    ['p69905', 'alphafold', 'P69905'],
    ['A0A024R161', 'alphafold', 'A0A024R161'],
    ['AF-P69905-F1', 'alphafold', 'P69905'],
    ['AF-P69905-F1-model_v6', 'alphafold', 'P69905'],
    ['hem', 'ligand', 'HEM'],
    ['A1AAA', 'ligand', 'A1AAA'],
  ])('%s is a %s', (id, kind, written) => expect(identify(id)).toEqual({ kind, id: written }));

  it.each(['hemoglobin', 'hemo', 'water', '0abc', '4hhb5', '', 'insulin', '4hhb 1bna'])(
    '“%s” is not an ID',
    (id) => expect(identify(id)).toBeNull(),
  );
});

describe('downloads', () => {
  it('say how far they are', async () => {
    const progress = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3]));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      async () => new Response(stream, { headers: { 'content-length': '3' } }),
    );
    const { data } = await fetchEntry({ kind: 'pdb', id: '4HHB' }, progress);
    expect([...data]).toEqual([1, 2, 3]);
    expect(progress.mock.calls).toEqual([[2, 3], [3, 3]]); // prettier-ignore
  });

  it('ask AlphaFold DB which file is current', async () => {
    const answer = [{ uniprotDescription: 'Insulin', bcifUrl: 'https://af/v6.bcif' }];
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/P01308') ? Response.json(answer) : new Response(url),
    );
    const { title, format, data } = await fetchEntry({ kind: 'alphafold', id: 'P01308' });
    expect({ title, format }).toEqual({ title: 'Insulin, predicted by AlphaFold', format: 'bcif' });
    expect(text(data)).toBe('https://af/v6.bcif');
  });

  it('use modelled coordinates for ligands without ideal ones', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('_model') ? new Response('model') : new Response('', { status: 404 }),
    );
    const { data, format } = await fetchEntry({ kind: 'ligand', id: 'HEM' });
    expect([text(data), format]).toEqual(['model', 'sdf']);
  });

  it.each([
    ['pdb', 'The PDB has no entry “X”', 'Couldn’t reach the PDB'],
    ['alphafold', 'AlphaFold DB has no model for “X”', 'Couldn’t reach AlphaFold DB'],
    ['ligand', 'The PDB has no ligand “X”', 'Couldn’t reach the PDB'],
  ] as const)('explain what went wrong with a %s', async (kind, missing, unreachable) => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(fetchEntry({ kind, id: 'X' })).rejects.toThrow(missing);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(fetchEntry({ kind, id: 'X' })).rejects.toThrow(unreachable);
  });
});

describe('search', () => {
  const details = (id: string, resolution: number[] | null) => ({
    rcsb_id: id,
    struct: { title: 'STRUCTURE OF A B-DNA DODECAMER' },
    exptl: [{ method: resolution ? 'X-RAY DIFFRACTION' : 'SOLUTION NMR' }],
    rcsb_entry_info: { resolution_combined: resolution },
    polymer_entities: [
      { rcsb_entity_source_organism: [{ ncbi_scientific_name: 'Homo sapiens' }] },
      { rcsb_entity_source_organism: [{ ncbi_scientific_name: 'Homo sapiens' }] },
      { rcsb_entity_source_organism: null },
    ],
  });

  it('keeps the order of the results', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json(
        url.includes('/graphql')
          ? { data: { entries: [details('1AAA', null), details('2BBB', [1.9])] } }
          : { result_set: [{ identifier: '2BBB' }, { identifier: '1AAA' }] },
      ),
    );
    expect(await searchEntries('dna')).toEqual([
      {
        id: '2BBB',
        title: 'Structure of a B-DNA dodecamer',
        organism: 'Homo sapiens',
        method: 'X-ray',
        resolution: 1.9,
      },
      expect.objectContaining({ id: '1AAA', method: 'NMR', resolution: null }),
    ]);
  });

  it('finds nothing without failing', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    expect(await searchEntries('qqzzxx')).toEqual([]);
  });

  it('says when the PDB can’t be reached', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(searchEntries('dna')).rejects.toThrow('Check your connection');
  });
});

describe('files', () => {
  it.each([
    ['1abc.pdb', '1abc', 'pdb'],
    ['pdb1abc.ent.gz', 'pdb1abc', 'pdb'],
    ['My model.v2.CIF', 'My model.v2', 'mmcif'],
    ['x.mmcif', 'x', 'mmcif'],
    ['x.bcif.gz', 'x', 'bcif'],
    ['atp.sdf', 'atp', 'sdf'],
    ['atp.mol2', 'atp', 'mol2'],
  ])('%s', (name, base, format) => expect(describeFile(name)).toEqual({ base, format }));

  it.each(['notes.txt', 'pdb', '.pdb', 'x.gz'])('%s is refused', async (name) => {
    expect(describeFile(name)).toBeNull();
    await expect(new FileShelf().add(new File(['x'], name), [])).rejects.toThrow('It reads PDB');
  });

  it('are unpacked when compressed, whatever their name', async () => {
    const shelf = new FileShelf();
    const packed = new File([gzipSync('ATOM')], 'model.pdb');
    expect(text((await shelf.add(packed, [])).data)).toBe('ATOM');
    const damaged = new File([gzipSync('ATOM').subarray(0, 12)], 'bad.pdb.gz');
    await expect(shelf.add(damaged, [])).rejects.toThrow('may be damaged');
  });

  it('never replace one another', async () => {
    const shelf = new FileShelf();
    const add = async (content: string, name: string, objects: string[] = []) => {
      const { name: file, object } = await shelf.add(new File([content], name), objects);
      return [file, object];
    };
    expect(await add('one', 'lab.pdb')).toEqual(['lab.pdb', 'lab']);
    expect(await add('two', 'lab.pdb')).toEqual(['lab_2.pdb', 'lab_2']);
    expect(await add('three', 'lab.cif')).toEqual(['lab.cif', 'lab_3']);
    expect(await add('four', '4hhb.pdb', ['4hhb'])).toEqual(['4hhb.pdb', '4hhb_2']);
    // The same file again is the same object.
    expect(await add('two', 'lab.pdb', ['lab', 'lab_2'])).toEqual(['lab_2.pdb', 'lab_2']);
    expect(text(shelf.get('lab_2.pdb').data)).toBe('two');
  });

  it('must be opened before they can be loaded', () => {
    expect(() => new FileShelf().get('C:\\lab\\x.pdb')).toThrow('only read files that you open');
  });
});

describe('names of objects', () => {
  it.each(['my model (2)', 'chain', 'IN', 'x-y+z', '%$!', 'first', "5'-end", 'Häm'])(
    '“%s” becomes something selections can use',
    (text) => {
      const name = objectName(text);
      expect(parseSelection(name, [name])).toEqual({ kind: 'object', names: [name] });
      expect(parseSelection(`${name} and chain A`, [name])).toMatchObject({ kind: 'and' });
    },
  );
  it('keeps names that are fine', () => expect(objectName('4hhb_A.v2')).toBe('4hhb_A.v2'));
});

describe('links', () => {
  it.each([
    ['#/4hhb', '4hhb'],
    ['?pdb=4hhb', '4hhb'],
    ['?pdb=1abc#/4hhb', '4hhb'],
    ['#/4hhb,1mbn', '4hhb 1mbn'],
    ['?pdb=4hhb+1mbn', '4hhb 1mbn'],
    ['#/P69905/', 'P69905'],
    ['#/%', '%'],
    ['', ''],
    ['#', ''],
    ['#/', ''],
  ])('%s', (link, codes) => {
    expect(codesInLink(new URL(link, 'https://heme.test/app/'))).toBe(codes);
  });
});

it('titles in capitals keep their abbreviations', () => {
  expect(sentenceCase('NMR STRUCTURE OF A DNA-BINDING PROTEIN WITH ATP')).toBe(
    'NMR structure of a DNA-binding protein with ATP',
  );
});
