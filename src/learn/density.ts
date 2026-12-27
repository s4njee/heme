import { count } from '../util/text';

/** One part of the explainer that comes with a density map (E14-S2). */
export interface DensityNote {
  readonly title: string;
  readonly text: string;
}

export type ShownMap = 'x-ray' | 'em';

const XRAY: readonly DensityNote[] = [
  {
    title: 'What the mesh is',
    text: 'X-rays are scattered by electrons, so what a crystal gives is a map of where the electrons are. The mesh wraps the places where the map is high. The atoms are the authors’ interpretation of it: they built a model that fits inside.',
  },
  {
    title: 'What the level means',
    text: 'The level is counted in σ, the map’s standard deviation, above its mean. At 1σ you see most of the well-ordered atoms. Raise it and only the clearest parts stay; lower it and noise appears, which can look like anything you hope to find.',
  },
  {
    title: 'The difference map',
    text: 'Fo–Fc is what was measured minus what the model predicts, usually drawn at 3σ. Green means there is something here that the model leaves out. Red means the model has atoms here that the data doesn’t support. A good model has little of either.',
  },
  {
    title: 'Is a ligand really there?',
    text: 'Look for mesh at 1σ that covers the whole ligand and follows its shape, with no red over it. If the mesh breaks up, covers only one end, or would fit a few water molecules just as well, be careful with conclusions about how the ligand binds.',
  },
  {
    title: 'One thing to keep in mind',
    text: 'The phases of an X-ray map come partly from the model itself, so the map leans towards what was built. Good-looking density is support, not proof. A ligand is most convincing when it already showed in a difference map made before it was added.',
  },
];

const EM: readonly DensityNote[] = [
  {
    title: 'What the surface is',
    text: 'In cryo-EM, electrons pass through frozen molecules, and thousands of pictures are combined into one map. It shows the electric potential of the molecule, which is high where its atoms are. The model was built to fit inside.',
  },
  {
    title: 'What the level means',
    text: 'The surface is drawn where the map has one chosen value. Heme starts from the one the authors recommend, when they gave one. Raise it and only the most rigid parts stay; lower it and flexible parts appear, followed by noise.',
  },
  {
    title: 'Not equally sharp everywhere',
    text: 'The resolution of a cryo-EM entry is an average. The core of a large complex is often much clearer than its edges, so check the density around the part you care about.',
  },
  {
    title: 'Is a ligand really there?',
    text: 'Compare it with the protein around it. A ligand whose density is as strong as that of the side chains it touches is well supported. If it only appears at a level where noise shows up too, it isn’t.',
  },
];

export const densityNotes = (map: ShownMap): readonly DensityNote[] => (map === 'em' ? EM : XRAY);

/** What to expect at a level in σ, for a line under the slider. */
export function levelNote(map: '2fo-fc' | 'fo-fc', sigmas: number): string {
  const height = Math.abs(sigmas);
  if (map === 'fo-fc') {
    if (height < 2.5) return 'Much of what shows at this level is noise.';
    return height < 4
      ? 'The usual level for a difference map. What shows is worth a look.'
      : 'Only strong differences show at this level.';
  }
  if (height < 0.8) return 'Low: noise shows too, so don’t read much into small pieces.';
  if (height <= 1.6) return 'The usual range. Well-ordered atoms should be covered.';
  return 'High: only the clearest parts of the structure show.';
}

/** How many atoms a cryo-EM surface encloses, which validation reports call atom inclusion. */
export function insideContour(heights: ArrayLike<number>, level: number): string | null {
  const known = Array.from(heights).filter((value) => !Number.isNaN(value));
  if (known.length === 0) return null;
  const inside = known.filter((value) => value >= level).length;
  const share = Math.round((100 * inside) / known.length);
  return `${inside.toLocaleString('en-US')} of ${count(known.length, 'atom')} (${share}%) ${inside === 1 ? 'lies' : 'lie'} inside the contour at this level.`;
}

export interface Support {
  readonly verdict: 'good' | 'partial' | 'poor';
  readonly text: string;
}

/**
 * How well a 2Fo–Fc map supports a group of atoms, from its height in σ at each. A rule of thumb
 * for reading a picture, not a replacement for the numbers in a validation report.
 */
export function densitySupport(sigmas: ArrayLike<number>): Support | null {
  const known = Array.from(sigmas).filter((value) => !Number.isNaN(value));
  if (known.length === 0) return null;
  const covered = known.filter((value) => value >= 1).length;
  const share = covered / known.length;
  const text =
    covered === known.length && known.length > 1
      ? `All ${count(known.length, 'atom')} lie in density above 1σ.`
      : `${covered.toLocaleString('en-US')} of ${count(known.length, 'atom')} ${covered === 1 ? 'lies' : 'lie'} in density above 1σ.`;
  if (share >= 0.9) return { verdict: 'good', text: `${text} The map supports this well.` };
  if (share >= 0.5) {
    return { verdict: 'partial', text: `${text} The rest is less certain, so check which part.` };
  }
  return { verdict: 'poor', text: `${text} The map gives little support for where these are.` };
}
