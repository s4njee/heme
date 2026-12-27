import { afterEach, describe, expect, it, vi } from 'vitest';
import { commonStart, complete, type Vocabulary } from '../../src/commands/complete';
import { Typed } from '../../src/state/typed';

const words: Vocabulary = {
  objects: [
    { name: '4hhb', group: 'globins', chains: ['A', 'B'], ligands: ['HEM', 'PO4'] },
    { name: '1mbn', group: 'globins', chains: ['A'], ligands: ['HEM'] },
  ],
  selections: ['active_site'],
  measurements: ['dist01'],
  interactions: [],
  densities: ['density', 'density_diff'],
  colors: ['mine'],
  scenes: ['001', 'front'],
  files: ['model.pdb'],
  scripts: ['figure.pml'],
};
const options = (text: string) => complete(text, words)?.options;
/** The text with the only option filled in. */
const filled = (text: string) => {
  const found = complete(text, words)!;
  expect(found.options).toHaveLength(1);
  return text.slice(0, found.start) + found.options[0];
};

describe('completion', () => {
  it('knows commands, after others as well', () => {
    expect(filled('spec')).toBe('spectrum');
    expect(options('set')).toEqual(expect.arrayContaining(['set', 'set_color', 'set_view']));
    expect(filled('fetch 4hhb; ori')).toBe('fetch 4hhb; orient');
    expect(filled('zoom\nspec')).toBe('zoom\nspectrum');
  });
  it('knows what each argument is', () => {
    expect(filled('show surf')).toBe('show surface');
    expect(filled('color mari')).toBe('color marine');
    expect(filled('color min')).toBe('color mine');
    expect(options('color by el')).toEqual(['by element', 'by electrostatic']);
    expect(filled('set stick_rad')).toBe('set stick_radius');
    expect(options('set valence, ')).toEqual(['on', 'off']);
    expect(filled('set bg_rgb, mari')).toBe('set bg_rgb, marine');
    expect(filled('disable dis')).toBe('disable dist01');
    expect(filled('run fig')).toBe('run figure.pml');
    expect(filled('@fig')).toBe('@figure.pml');
    expect(filled('scene fr')).toBe('scene front');
    expect(filled('scene front, sto')).toBe('scene front, store');
    expect(filled('help symex')).toBe('help symexp');
    expect(filled('png a.png, background=mari')).toBe('png a.png, background=marine');
  });
  it('knows what is in the scene, in the middle of a selection', () => {
    expect(filled('zoom act')).toBe('zoom active_site');
    expect(options('color red, chain ')).toEqual(['A', 'B']);
    expect(filled('show sticks, (resn HE')).toBe('show sticks, (resn HEM');
    expect(filled('select x, 1mb')).toBe('select x, 1mbn');
  });
  it('has nothing to say about other things', () => {
    expect(complete('', words)).toBeNull();
    expect(complete('xyzzy a', words)).toBeNull();
    expect(complete('fetch 4h', words)).toBeNull();
    expect(complete('spectrum', words)).toBeNull();
  });
  it('finds what all options have in common', () => {
    expect(commonStart(['set_name', 'set_view', 'set_color'])).toBe('set_');
    expect(commonStart(['A', 'B'])).toBe('');
  });
});

describe('lines that were typed', () => {
  const storage = () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('come back, and so does what was being typed', () => {
    storage();
    const typed = new Typed();
    typed.add('fetch 4hhb');
    typed.add('zoom');
    typed.add('zoom');
    expect(typed.step(-1, 'col')).toBe('zoom');
    expect(typed.step(-1, 'zoom')).toBe('fetch 4hhb');
    expect(typed.step(-1, 'fetch 4hhb')).toBeNull();
    expect(typed.step(1, '')).toBe('zoom');
    expect(typed.step(1, '')).toBe('col');
    expect(typed.step(1, '')).toBeNull();
    // After a reload.
    expect(new Typed().step(-1, '')).toBe('zoom');
  });
  it('do without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    const typed = new Typed();
    typed.add('zoom');
    expect(typed.step(-1, '')).toBe('zoom');
  });
});
