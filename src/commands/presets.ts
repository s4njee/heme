import {
  type Coloring,
  DEFAULT_DRAWING,
  type DrawingOptions,
  type Engine,
  EngineError,
  type Representation,
  REPRESENTATIONS,
} from '../engine';

import { CommandError } from './types';

interface Preset {
  readonly label: string;
  readonly summary: string;
  /** What to show, and of which atoms. Everything else is hidden. */
  readonly show: Partial<Record<Representation, string>>;
  readonly drawing?: Partial<DrawingOptions>;
  /** How to colour the protein or nucleic acid. */
  readonly coloring?: Coloring;
}

const LIGANDS = 'organic or (inorganic and bound_to inorganic)';
/** Atoms on their own, which sticks would hardly show. */
const IONS = 'inorganic and not bound_to inorganic';
/** Residues that touch a ligand. */
const POCKET = 'byres (polymer within 4 of organic)';

/** Named after PyMOL's, whose spirit they follow. */
export const PRESETS = {
  default: {
    label: 'Default',
    summary: 'cartoon with ligands as sticks, as when a file is opened',
    show: { cartoon: 'polymer', sticks: LIGANDS, spheres: IONS },
  },
  simple: {
    label: 'Simple',
    summary: 'only the path of each chain, and the ligands',
    show: { ribbon: 'polymer', sticks: LIGANDS, nb_spheres: IONS },
  },
  ligand_sites: {
    label: 'Ligand sites',
    summary: 'ligands, with the residues and waters that touch them',
    show: {
      cartoon: 'polymer',
      ball_and_stick: LIGANDS,
      sticks: POCKET,
      spheres: IONS,
      nb_spheres: 'solvent within 3.5 of organic',
    },
    drawing: { cartoonTransparency: 0.6, stickRadius: 0.12 },
  },
  pretty: {
    label: 'Pretty',
    summary: 'cartoon inside a see-through surface',
    show: { cartoon: 'polymer', ball_and_stick: LIGANDS, spheres: IONS, surface: 'polymer' },
    drawing: { helices: 'fancy', surfaceTransparency: 0.75 },
  },
  publication: {
    label: 'Publication',
    summary: 'clean cartoon with flat helices and solid ligands, for figures',
    show: { cartoon: 'polymer', sticks: LIGANDS, spheres: IONS },
    drawing: { helices: 'fancy', bases: 'blocks', stickRadius: 0.3, bondOrders: false },
  },
  technical: {
    label: 'Technical',
    summary: 'every atom and bond as lines, with waters',
    show: { ribbon: 'polymer', lines: 'polymer', sticks: LIGANDS, nb_spheres: 'not polymer' },
    drawing: { stickRadius: 0.12 },
  },
  by_domain: {
    label: 'By domain',
    summary: 'cartoon coloured by compact parts of each chain, which Heme estimates',
    show: { cartoon: 'polymer', sticks: LIGANDS, spheres: IONS },
    coloring: { kind: 'domain' },
  },
} as const satisfies Record<string, Preset>;

export type PresetName = keyof typeof PRESETS;
export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

export async function applyPreset(view: Engine, name: PresetName, target: string): Promise<void> {
  const found = view.objects().find((one) => one.name.toLowerCase() === target.toLowerCase());
  if (!found) throw new CommandError(`There is no object called “${target}”.`);
  const { name: object, drawing } = found;
  const preset: Preset = PRESETS[name];
  // These two are about what is in the file, not how it looks, so they stay as they are.
  const { hydrogens, alternate } = drawing;
  await view.setDrawing({ ...DEFAULT_DRAWING, ...preset.drawing, hydrogens, alternate }, object);

  const withAtoms = async (selection: string, act: (selection: string) => Promise<void>) => {
    const atoms = `${object} and (${selection})`;
    if (view.count(atoms) > 0) await act(atoms);
  };
  for (const representation of REPRESENTATIONS) {
    const wanted = preset.show[representation];
    if (wanted) await withAtoms(wanted, (atoms) => view.show(representation, atoms));
  }
  // Last, so the view never goes blank.
  for (const representation of REPRESENTATIONS) {
    const wanted = preset.show[representation];
    await withAtoms(wanted ? `not (${wanted})` : 'all', (atoms) =>
      view.hide(representation, atoms),
    );
  }
  await withAtoms('polymer', (atoms) => view.setColor({ kind: 'chain' }, atoms));
  const { coloring } = preset;
  if (coloring) {
    // Leaves the chains' colours where it has nothing to say, as in DNA.
    await withAtoms('polymer', (atoms) =>
      view.setColor(coloring, atoms).catch((error: unknown) => {
        if (!(error instanceof EngineError && error.code === 'nothing-to-color')) throw error;
      }),
    );
  }
  await withAtoms('polymer', (atoms) =>
    view.setColor({ kind: 'element', keepCarbons: true }, atoms),
  );
  await withAtoms('not polymer', (atoms) =>
    view.setColor({ kind: 'element', keepCarbons: false }, atoms),
  );
}
