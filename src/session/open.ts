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
