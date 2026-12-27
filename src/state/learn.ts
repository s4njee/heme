import type { SceneNote } from '../commands/types';
import type { Annotation, AnnotationKind } from '../data/annotations';
import type { UniprotAlignment } from '../engine';
import { read, remember } from './preferences';

/** What the Learn panel can show (Epic 13). */
export const TOPICS = {
  about: 'About this structure',
  residue: 'Residue or ligand',
  amino_acids: 'Amino acids',
  levels: 'Levels of structure',
  sites: 'Sites and domains',
  tour: 'Guided tours',
  worksheet: 'Worksheet',
  glossary: 'Glossary',
} as const;
export type Topic = keyof typeof TOPICS;

export const isTopic = (name: string): name is Topic => name in TOPICS;

/** The panel's topic, and what inside it: a selection, a tour, a term or an amino acid. */
export interface Learning {
  readonly topic: Topic;
  readonly item: string;
}

/**
 * A UniProt feature put on a chain of a structure, in the author numbering of the file, to mark
 * under the sequence (E13-S9).
 */
export interface Track {
  readonly object: string;
  readonly chain: string;
  readonly kind: AnnotationKind;
  readonly label: string;
  readonly from: number;
  readonly to: number;
}

/**
 * Where a feature falls in the file's own numbering: nowhere if the chain doesn't reach it, and
 * two places for the ends of a disulfide bond.
 */
export function placesOf(
  { kind, from, to }: Pick<Annotation, 'kind' | 'from' | 'to'>,
  alignment: UniprotAlignment,
): { readonly from: number; readonly to: number }[] {
  if (kind === 'disulfide' && from !== to) {
    return [from, to].flatMap((end) => placesOf({ kind, from: end, to: end }, alignment));
  }
  if (to < alignment.from || from > alignment.to) return [];
  const shift = alignment.authorFrom - alignment.from;
  return [{ from: Math.max(from, alignment.from) + shift, to: Math.min(to, alignment.to) + shift }];
}

/** What each kind of annotation is marked in. They have to tell apart on both backgrounds. */
export const TRACK_COLORS: Readonly<Record<AnnotationKind, string>> = {
  active_site: '#e5484d',
  binding_site: '#f5a524',
  site: '#d6b941',
  domain: '#5b8def',
  motif: '#8e6fe0',
  modification: '#3dd68c',
  disulfide: '#e8c46a',
  variant: '#ef5f9c',
  mutagenesis: '#8c8c8c',
};

/** A scene with narration, which is what a tour of your own is made of (E13-S7). */
export interface Narrated {
  readonly key: string;
  readonly note: SceneNote;
  readonly picture: string;
}

export function narratedIn(
  scenes: ReadonlyMap<string, { readonly note?: SceneNote; readonly picture: string }>,
): Narrated[] {
  return [...scenes].flatMap(([key, { note, picture }]) => (note ? [{ key, note, picture }] : []));
}

/**
 * What a student has answered, kept in this browser only: nothing is sent anywhere and no account
 * is needed (E13-S13). Answers are not commands, so they never travel in a link.
 */
export type Answers = Readonly<Record<string, string>>;

const key = (lesson: string) => `answers.${lesson.toLowerCase().replace(/\s+/g, '_') || 'lesson'}`;

export function readAnswers(lesson: string): Answers {
  const saved = read(key(lesson));
  if (!saved) return {};
  try {
    const found: unknown = JSON.parse(saved);
    if (!found || typeof found !== 'object') return {};
    return Object.fromEntries(
      Object.entries(found as Record<string, unknown>).flatMap(([scene, answer]) =>
        typeof answer === 'string' ? [[scene, answer]] : [],
      ),
    );
  } catch {
    return {};
  }
}

export function keepAnswers(lesson: string, answers: Answers): void {
  remember(key(lesson), JSON.stringify(answers));
}
