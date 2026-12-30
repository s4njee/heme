import { formatCommand } from './parser';
import type { Command, CommandName } from './types';

/** Commands that PyMOL doesn't have. */
const ONLY_HEME: ReadonlySet<CommandName> = new Set([
  'spin',
  'preset',
  'lighting',
  'lamp',
  'look',
  'lens',
  'field',
  'hollows',
  'learn',
  'level',
  'tour',
  'lesson',
  'narrate',
  'question',
  'rotamers',
  'mutate',
] as const);

/** The commands of a session as a script, which `run` can do again. */
export function formatScript(commands: readonly Command[]): string {
  const lines = ['# Saved by Heme. Run it there with “run”, or in PyMOL with @.'];
  if (commands.some(({ name }) => name === 'load')) {
    lines.push('# Open the files that it loads first: a web page can’t find them on its own.');
  }
  if (commands.some(({ name, args }) => ONLY_HEME.has(name) || isScheme(args))) {
    lines.push(
      '# PyMOL doesn’t know some of these: spin, preset, lighting, lamp, look, lens, field, hollows, what Heme teaches with, and colouring “by” something.',
    );
  }
  return `${[...lines, '', ...commands.map(formatCommand)].join('\n')}\n`;
}

const isScheme = (args: Command['args']) => 'color' in args && /^by\s/.test(args.color ?? '');
