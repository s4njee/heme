import { again } from '../files';
import { describeResidue } from '../analysis/names';
import { aminoAcid } from '../learn/amino-acids';
import { LEVEL_ABOUT, LEVEL_NAMES, LEVELS, type Level, levelCommands } from '../learn/levels';
import { isTopic, TOPICS } from '../state/learn';
import { objectName } from '../selection/names';
import { closest } from '../util/closest';
import { count } from '../util/text';
import { CommandError, type CommandName, type Registry, type SceneNote } from './types';
import { parseChoice } from './values';

/** The commands of Epic 13: things to read, tours to follow, and one residue made into another. */
type LearnCommand = Extract<
  CommandName,
  'learn' | 'level' | 'tour' | 'lesson' | 'narrate' | 'question' | 'rotamers' | 'mutate'
>;

const QUESTION_KINDS = ['text', 'select', 'none'] as const;

/** The scene a note belongs to, named as `scene` names them. */
function sceneOf(scenes: ReadonlyMap<string, unknown>, key: string): string {
  const wanted = key.trim().toLowerCase();
  const found = [...scenes.keys()].find((one) => one.toLowerCase() === wanted);
  if (found !== undefined) return found;
  if (scenes.size === 0) {
    throw new CommandError(`No scene is stored yet. Use “scene ${key || 'first'}, store” first.`);
  }
  const near = closest(key, [...scenes.keys()]);
  throw new CommandError(
    `There is no scene called “${key}”.${near ? ` Did you mean “${near}”?` : ` There is ${[...scenes.keys()].join(', ')}.`}`,
  );
}

const percent = (share: number) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

/** The tours are long texts, so they are loaded when someone asks for one. */
const loadTours = () => again(() => import('../learn/tours'));

export const LEARN_COMMANDS: Pick<Registry, LearnCommand> = {
  learn: {
    name: 'learn',
    summary: `Open the Learn panel, which explains what is on screen.
  topic: ${Object.keys(TOPICS).join(', ')}
  item: a selection, a tour, a term or an amino acid, depending on the topic`,
    example: 'learn about',
    params: [
      { name: 'topic', kind: Object.keys(TOPICS) },
      { name: 'item', rest: true },
    ],
    once: true,
    run({ teach }, { topic, item }) {
      const wanted = (topic ?? 'about').trim().toLowerCase();
      if (!isTopic(wanted)) {
        const near = closest(wanted, Object.keys(TOPICS));
        throw new CommandError(
          `There is nothing to learn called “${topic}”.${near ? ` Did you mean “${near}”?` : ''} There is ${Object.keys(TOPICS).join(', ')}.`,
        );
      }
      teach(wanted, item?.trim() ?? '');
      return Promise.resolve();
    },
  },
  level: {
    name: 'level',
    summary: `Show one of the four levels of protein structure, and say what it means.
  name: ${LEVELS.join(', ')}
  object: the one to show it on; the first one if left out`,
    example: 'level secondary',
    params: [
      { name: 'name', required: true, kind: LEVELS },
      { name: 'object', kind: 'object' },
    ],
    once: true,
    async run({ engine, session, teach }, { name, object }) {
      const level = parseChoice(name, LEVELS, 'name') as Level;
      const view = await engine();
      const objects = view.objects();
      const chosen = object ? objectName(object) : objects[0]?.name;
      if (!chosen) throw new CommandError('Load a structure first.');
      const facts = view.entry(chosen);
      await session.run(levelCommands(level, chosen, facts).join('\n'), { keepGoing: false });
      teach('levels', level);
      return `${LEVEL_NAMES[level]} structure: ${LEVEL_ABOUT[level].toLowerCase()}.`;
    },
  },
  tour: {
    name: 'tour',
    summary: `Open a guided tour: a few scenes with something to read at each.
  name: which tour, or nothing to list them`,
    example: 'tour oxygen',
    params: [{ name: 'name' }],
    once: true,
    async run({ teach }, { name }) {
      const { tour, tours } = await loadTours();
      const wanted = name?.trim().toLowerCase() ?? '';
      if (!wanted) {
        teach('tour', '');
        return [
          'Tours:',
          ...tours().map((one) => `${one.id} — ${one.title}`),
          'Open one with “tour oxygen”.',
        ].join('\n');
      }
      const found = tour(wanted);
      if (!found) {
        const near = closest(
          wanted,
          tours().map(({ id }) => id),
        );
        throw new CommandError(
          `There is no tour called “${name}”.${near ? ` Did you mean “${near}”?` : ''} Type “tour” to see them all.`,
        );
      }
      teach('tour', found.id);
      return `${found.title}: ${count(found.steps.length, 'step')}.`;
    },
  },
  lesson: {
    name: 'lesson',
    summary:
      'Name the lesson that the narrated scenes make up. The name goes with it into a link or a file, and student answers are kept under it in this browser.',
    example: 'lesson Oxygen binding',
    params: [{ name: 'title', rest: true }],
    run({ notes }, { title }) {
      notes.lesson = title?.trim() ?? '';
      return Promise.resolve(
        notes.lesson ? `The lesson is called “${notes.lesson}”.` : 'The lesson has no name now.',
      );
    },
  },
  narrate: {
    name: 'narrate',
    summary: `Put a title and a text on a stored scene, which turns it into a step of a tour.
  key: the scene
  text: what to read at that step; quote it if it has commas`,
    example: 'narrate 001, The heme pocket, The iron is held by a histidine.',
    params: [
      { name: 'key', required: true, kind: 'scene' },
      { name: 'title' },
      { name: 'text', rest: true },
    ],
    run({ scenes }, { key, title, text }) {
      const found = sceneOf(scenes, key);
      const scene = scenes.get(found)!;
      const note: SceneNote = {
        title: title?.trim() ?? '',
        text: text?.trim() ?? '',
        ...(scene.note?.question ? { question: scene.note.question } : {}),
      };
      const empty = !note.title && !note.text;
      const { note: before, ...rest } = scene;
      void before;
      scenes.set(found, empty ? rest : { ...rest, note });
      return Promise.resolve(
        empty ? `Took the narration off ${found}.` : `Narrated the scene ${found}.`,
      );
    },
  },
  question: {
    name: 'question',
    summary: `Ask something at a narrated scene. Answers stay in the student’s own browser.
  kind: text for an answer they write, select for one they answer by clicking a residue, none to take the question away
  prompt: what to ask`,
    example: 'question 001, select, Which residue holds the iron?',
    params: [
      { name: 'key', required: true, kind: 'scene' },
      { name: 'kind', required: true, kind: QUESTION_KINDS },
      { name: 'prompt', rest: true },
    ],
    run({ scenes }, { key, kind, prompt }) {
      const found = sceneOf(scenes, key);
      const scene = scenes.get(found)!;
      const wanted = parseChoice(kind, QUESTION_KINDS, 'kind');
      if (wanted === 'none') {
        if (!scene.note) return Promise.resolve(`The scene ${found} has no question.`);
        const { question, ...note } = scene.note;
        void question;
        scenes.set(found, { ...scene, note });
        return Promise.resolve(`Took the question off ${found}.`);
      }
      const text = prompt?.trim() ?? '';
      if (!text) throw new CommandError('Missing prompt: what the question asks.');
      const note = scene.note ?? { title: '', text: '' };
      scenes.set(found, { ...scene, note: { ...note, question: { kind: wanted, prompt: text } } });
      return Promise.resolve(`Asked a question at ${found}.`);
    },
  },
  rotamers: {
    name: 'rotamers',
    summary: `List the shapes a side chain is usually found in, with how often each is seen.
  residue: a three-letter code such as TRP, or a selection of one residue`,
    example: 'rotamers LEU',
    params: [{ name: 'residue', required: true }],
    once: true,
    async run({ engine }, { residue }) {
      const text = residue.trim();
      const view = await engine();
      const component = /^[a-z]{3}$/i.test(text)
        ? text.toUpperCase()
        : (await view.residueFacts(text)).residueName;
      const all = view.rotamers(component);
      if (all.length === 0) {
        const known = aminoAcid(component);
        throw new CommandError(
          known
            ? `${known.name} has no side chain to turn, so it has no rotamers.`
            : `Heme has rotamers only for the 20 amino acids, and “${text}” isn’t one of them.`,
        );
      }
      return [
        `${aminoAcid(component)?.name ?? component}, ${count(all.length, 'rotamer')}:`,
        ...all.map(
          ({ name, frequency, chis }) =>
            `${name} ${percent(frequency)} — χ ${chis.map((one) => `${one}°`).join(', ')}`,
        ),
      ].join('\n');
    },
  },
  mutate: {
    name: 'mutate',
    summary: `Make one residue into another amino acid, keeping its backbone, and see what that runs into. It is a model of the shape, not a prediction of whether the protein would hold.
  selection: one residue
  residue: the amino acid to make it, such as TRP
  rotamer: which shape its side chain takes; the commonest one if left out`,
    example: 'mutate chain A and resi 42, TRP',
    params: [
      { name: 'selection', required: true },
      { name: 'residue', required: true },
      { name: 'rotamer' },
    ],
    async run({ engine, teach }, { selection, residue, rotamer }) {
      const view = await engine();
      const made = await view.mutate(selection, residue.trim(), {
        ...(rotamer?.trim() ? { rotamer: rotamer.trim() } : {}),
      });
      teach('residue', made.selection);
      const name = aminoAcid(made.to)?.name.toLowerCase() ?? made.to;
      const shape = made.rotamer
        ? `, in rotamer ${made.rotamer.name}, which is seen ${percent(made.rotamer.frequency)} of the time`
        : '';
      const changes = [
        made.clashes.length > 0
          ? `${count(made.clashes.length, 'clash')}, the worst ${made.clashes[0]!.overlap.toFixed(2)} Å into another atom`
          : 'nothing it runs into',
        ...(made.lost.length > 0 ? [`${count(made.lost.length, 'interaction')} lost`] : []),
        ...(made.gained.length > 0 ? [`${made.gained.length} gained`] : []),
      ];
      return [
        `${describeResidue({ ...made.residue, residueName: made.from })} is now ${name}${shape}.`,
        `${changes.join(', ')}.`,
      ].join(' ');
    },
  },
};
