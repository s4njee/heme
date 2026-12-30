import { parseCommand } from '../commands/parser';
import { COMMANDS } from '../commands/registry';
import { type Command, CommandError, type Recorded } from '../commands/types';
import type { FileShelf } from '../data/files';
import type { SavedSession } from './format';

/** Put the files of a session on the shelf, and make its texts commands again. */
export function prepareSession(
  { commands, files }: SavedSession,
  shelf: Pick<FileShelf, 'restore'>,
): { commands: readonly Recorded[]; problems: readonly CommandError[] } {
  // Another file with the same name can be open already.
  const opened = new Map(files.map((file) => [file.name, shelf.restore(file)]));
  const problems: CommandError[] = [];
  const recorded = commands.flatMap(({ text, from }): Recorded[] => {
    let command: Command;
    try {
      command = parseCommand(text);
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      problems.push(new CommandError(`${text}: ${error.message}`));
      return [];
    }
    // A session only rebuilds a scene. Opening one mustn't save files or copy anything.
    if (COMMANDS[command.name].once) return [];
    if (command.name === 'load') {
      const file = opened.get(command.args.filename);
      if (file) {
        const { object = file.object } = command.args;
        command = { name: 'load', args: { filename: file.name, object } };
      }
    }
    return [{ command, ...(from ? { from } : {}) }];
  });
  return { commands: recorded, problems };
}

/**
 * Whether a session, or one of its scenes, asks for what only our renderer can show: lamps, a look,
 * a lens, field lines, hollows, mist or something that moves. Lamps and a lens that are only there
 * because they usually are don't count, so whoever chose Mol* keeps it.
 */
export function needsOurs(commands: readonly Recorded[]): boolean {
  const on = new Set<string>();
  const turn = (name: string, choice?: string) =>
    choice?.trim() === 'off' ? on.delete(name) : on.add(name);
  for (const { command } of commands) {
    if (
      command.name === 'lamp' ||
      command.name === 'lens' ||
      command.name === 'field' ||
      command.name === 'hollows'
    ) {
      turn(command.name, command.args.selection);
    } else if (command.name === 'morph') on.add(command.name);
    else if (command.name === 'look') turn(command.name, command.args.name);
    else if (command.name === 'density') {
      if (command.args.style?.trim().toLowerCase() === 'mist') on.add('mist');
    } else if (command.name === 'contour') {
      turn('mist', command.args.style.trim().toLowerCase() === 'mist' ? 'mist' : 'off');
    } else if (command.name === 'reinitialize') on.clear();
    else if (command.name === 'scene' && on.size > 0) return true;
  }
  return on.size > 0;
}
