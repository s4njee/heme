import type { Recorded } from '../commands/types';
import { formatCommand } from '../commands/parser';
import type { FileShelf } from '../data/files';
import type { CameraView } from '../engine';
import type { SavedFile, SavedSession } from './format';

/** These only move the camera, and where it is in the end is saved anyway. */
const CAMERA_ONLY = new Set(['zoom', 'center', 'orient', 'reset', 'turn', 'move', 'clip']);
/** How the mouse works and what is on screen besides the scene is up to whoever opens it. */
const HABITS = new Set(['mouse_mode', 'mouse_selection_mode', 'seq_view']);

/** What there is to save. */
export function takeSession(
  commands: readonly Recorded[],
  camera: CameraView | null,
  shelf: Pick<FileShelf, 'get'>,
): SavedSession {
  const files = new Map<string, SavedFile>();
  const kept = commands.filter(({ command }) => {
    if (command.name === 'set') return !HABITS.has(command.args.name.trim().toLowerCase());
    return !CAMERA_ONLY.has(command.name);
  });
  for (const { command } of kept) {
    if (command.name !== 'load') continue;
    const { name, object, format, data } = shelf.get(command.args.filename);
    files.set(name, { name, object, format, data });
  }
  return {
    commands: kept.map(({ command, from }) => ({
      text: formatCommand(command),
      ...(from ? { from } : {}),
    })),
    camera,
    files: [...files.values()],
  };
}
