import { DownloadError } from '../data/download';
import { FileError } from '../data/files';
import { type CameraView, type Engine, EngineError, type Snapshot } from '../engine';
import { MovieError } from '../media/encoder';
import { PLAINLY, SessionError } from '../session/format';
import { takeSession } from '../session/take';
import { count } from '../util/text';
import { formatCommand, parseCommand, readScript, type ScriptLine } from './parser';
import { COMMANDS } from './registry';
import {
  type Command,
  type CommandContext,
  CommandError,
  type CommandSpec,
  type Recorded,
  type ScriptOptions,
  type Session,
} from './types';

export interface LogEntry {
  readonly id: number;
  readonly kind: 'command' | 'output' | 'error';
  readonly text: string;
}

/** What undo and redo would do, as a person would type it, or null if there is nothing. */
export interface HistoryState {
  readonly undo: string | null;
  readonly redo: string | null;
}

export interface CommandBusEvents {
  onLog(entry: LogEntry): void;
  /** How many commands are running or waiting. */
  onPending(count: number): void;
  onHistory?(state: HistoryState): void;
}

/** Snapshots share what hasn't changed between them, but in a large scene they still add up. */
const MOST_STEPS_BACK = 50;
/** A script that runs itself would never end. */
const DEEPEST_SCRIPT = 8;

/** Everything that commands can change. */
interface Saved {
  readonly scene: Snapshot;
  readonly camera: CameraView;
  readonly names: Names;
}

type Names = Pick<CommandContext, 'colors' | 'scenes' | 'views'>;

/** Something that undo takes back in one go. */
interface Step {
  /** One; for a movie the last of each kind, and for a session all that are in it. */
  readonly commands: Recorded[];
  /** What to call it, if that isn't what its commands say. */
  readonly title?: string;
  /** Whether nothing from before it is left, so that its commands are enough to rebuild the scene. */
  readonly fresh?: boolean;
  readonly quiet: boolean;
  /** Null when it was too long ago. */
  before: Saved | null;
  /** Going back leaves the camera alone if this didn't move it: people do that by hand as well. */
  readonly movedCamera: boolean;
}

interface Undone extends Step {
  readonly before: Saved;
  readonly after: Saved;
}

/**
 * The one way to change anything (plan D5). Buttons dispatch the same commands that people type,
 * and both end up in the log as PyMOL-style text.
 */
export class CommandBus {
  private queue: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private nextId = 1;
  private depth = 0;
  private steps: Step[] = [];
  private undone: Undone[] = [];
  /** How everything was when the engine started. */
  private blank: Saved | null = null;
  private readonly context: CommandContext;

  constructor(
    context: Omit<CommandContext, 'session'>,
    private readonly events: CommandBusEvents,
  ) {
    const session: Session = {
      undo: (steps) => this.undo(steps),
      redo: (steps) => this.redo(steps),
      run: (text, options) => this.runLines(readScript(text), options),
      commands: () => this.history,
      take: async () => {
        const recorded = this.recorded();
        const engine = await this.context.engine();
        const taken = takeSession(recorded, engine.getView(), this.context.files);
        if (taken.commands.length === 0 || engine.lamps('').light) return taken;
        // Mol* shows no lamps and no lens, so whoever opens this shouldn't get them unasked.
        const plainly = PLAINLY.map((text) => ({ text }));
        return { ...taken, commands: [...plainly, ...taken.commands] };
      },
      reset: () => this.reset(),
    };
    this.context = { ...context, session };
  }

  /** Commands that succeeded, oldest first: enough to rebuild the scene from nothing. */
  get history(): readonly Command[] {
    return this.recorded().map(({ command }) => command);
  }

  recorded(): readonly Recorded[] {
    const start = this.steps.findLastIndex(({ fresh }) => fresh);
    return this.steps.slice(Math.max(0, start)).flatMap(({ commands }) => commands);
  }

  /** Run a command from the interface. Resolves to whether it worked; errors go to the log. */
  dispatch(command: Command): Promise<boolean> {
    return this.enqueue(async () => {
      this.log('command', formatCommand(command));
      return this.execute(command);
    });
  }

  /** Run typed text: one or more commands. Stops at the first that fails. */
  run(text: string): Promise<boolean> {
    return this.enqueue(async () => {
      const lines = readScript(text);
      const isLong = lines.some(({ line }) => line !== lines[0]!.line);
      return (await this.runEach(lines, { keepGoing: false, numbered: isLong })).failed === 0;
    });
  }

  /** Run a script that was pasted. The log says which line a mistake is in. */
  runScript(text: string, options: ScriptOptions): Promise<boolean> {
    return this.enqueue(async () => {
      try {
        this.log('output', await this.runLines(readScript(text), options));
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
  }

  /**
   * Run past commands again without logging them, to rebuild the scene after the GPU was lost, and
   * put the camera where it was. Mistakes are logged, and don't stop the rest.
   */
  replay(commands: readonly Recorded[], camera: CameraView | null): Promise<boolean> {
    return this.enqueue(async () => {
      // What was saved belongs to an engine that is gone.
      this.steps = [];
      this.undone = [];
      this.blank = null;
      this.context.scenes.clear();
      this.context.views.clear();
      return (await this.repeat(commands, camera, (one) => this.record(one))) === commands.length;
    });
  }

  /**
   * Open a saved session in place of what is there. If there was something, undo takes the whole
   * session back in one go. `name` is what to call it.
   */
  open(name: string, commands: readonly Recorded[], camera: CameraView | null): Promise<boolean> {
    return this.enqueue(async () => {
      const worked =
        this.steps.length === 0
          ? await this.repeat(commands, camera, (one) => this.record(one))
          : await this.replace(`open ${name}`, commands, camera);
      const failed = commands.length - worked;
      const what = count(commands.length, 'command');
      this.log(
        'output',
        failed === 0
          ? `Opened ${name}, from ${what}.`
          : `Opened ${name}. Of ${what}, ${failed} failed, so something is missing.`,
      );
      return failed === 0;
    });
  }

  private async replace(
    title: string,
    commands: readonly Recorded[],
    camera: CameraView | null,
  ): Promise<number> {
    const before = save(await this.context.engine(), namesOf(this.context));
    const done: Recorded[] = [];
    try {
      await this.reset();
      return await this.repeat(commands, camera, async (command, from) => {
        await this.perform(command);
        done.push({ command, ...(from ? { from } : {}) });
      });
    } finally {
      const step = { commands: done, title, fresh: true, quiet: false, before, movedCamera: true };
      await this.push(step);
    }
  }

  /** Returns how many worked. */
  private async repeat(
    commands: readonly Recorded[],
    camera: CameraView | null,
    run: (command: Command, from?: CameraView) => Promise<unknown>,
  ): Promise<number> {
    const engine = await this.context.engine();
    let worked = 0;
    for (const [i, { command, from }] of commands.entries()) {
      this.context.progress(`Rebuilding the view… ${i + 1} of ${commands.length}`);
      try {
        if (from) engine.setView(from, 0);
        await run(command, from);
        worked++;
      } catch (error) {
        this.fail(error, `${formatCommand(command)}: `);
      }
    }
    if (camera) engine.setView(camera, 0);
    return worked;
  }

  /** Undo leaves nothing to go back to when everything was taken back, so this is kept apart. */
  private async reset(): Promise<void> {
    this.context.player.stop();
    if (!this.blank) return;
    const engine = await this.context.engine();
    const { mouseMode, sequence } = engine.view();
    await this.goTo(this.blank, true);
    // These are habits, and not part of what is shown.
    await engine.configure({ mouseMode, sequence });
    this.context.notes.scene = null;
  }

  /**
   * Run one of many steps, such as those of a movie, after whatever is waiting. It isn't logged, and
   * the history has only the last of its kind. `wanted` says whether it still makes sense then.
   */
  quietly(command: Command, wanted: () => boolean = () => true): Promise<boolean> {
    const result = this.queue.then(async () => {
      if (!wanted()) return false;
      const last = this.steps.at(-1);
      try {
        if (last?.quiet && this.undone.length === 0) {
          await this.perform(command, true);
          const same = last.commands.findIndex((one) => kindOf(one.command) === kindOf(command));
          if (same >= 0) last.commands.splice(same, 1);
          last.commands.push({ command });
        } else await this.record(command, true);
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.queue = result;
    return result;
  }

  private enqueue(job: () => Promise<boolean>): Promise<boolean> {
    this.events.onPending(++this.pending);
    const result = this.queue
      .then(job)
      .catch((error: unknown) => {
        this.fail(error);
        return false;
      })
      .finally(() => this.events.onPending(--this.pending));
    this.queue = result;
    return result;
  }

  private async execute(command: Command, where = ''): Promise<boolean> {
    try {
      const output = await this.record(command);
      if (output) this.log('output', output);
      return true;
    } catch (error) {
      this.fail(error, where);
      return false;
    }
  }

  // ── Scripts ──────────────────────────────────────────────────────────────

  private async runLines(
    lines: readonly ScriptLine[],
    { keepGoing }: ScriptOptions,
  ): Promise<string> {
    if (lines.length === 0) throw new CommandError('There are no commands in the script.');
    if (this.depth >= DEEPEST_SCRIPT) {
      throw new CommandError('The scripts run each other without an end.');
    }
    const { failed, ran } = await this.runEach(lines, { keepGoing, numbered: true });
    if (failed === 0) return `Ran ${count(ran, 'command')}.`;
    if (keepGoing) return `Ran ${count(ran, 'command')}, of which ${failed} failed.`;
    const left = lines.length - ran;
    throw new CommandError(
      `The script stopped at line ${lines[ran - 1]!.line}.${left > 0 ? ` ${count(left, 'command')} after it didn’t run.` : ''}`,
    );
  }

  private async runEach(
    lines: readonly ScriptLine[],
    { keepGoing, numbered }: ScriptOptions & { numbered: boolean },
  ): Promise<{ ran: number; failed: number }> {
    let [ran, failed] = [0, 0];
    this.depth++;
    try {
      for (const { line, text } of lines) {
        const where = numbered ? `Line ${line}: ` : '';
        this.log('command', text);
        ran++;
        let command: Command;
        try {
          command = parseCommand(text);
        } catch (error) {
          this.fail(error, where);
          failed++;
          if (keepGoing) continue;
          break;
        }
        if (await this.execute(command, where)) continue;
        failed++;
        if (!keepGoing) break;
      }
    } finally {
      this.depth--;
    }
    return { ran, failed };
  }

  // ── Undo and redo ────────────────────────────────────────────────────────

  /** Run a command, and remember how the scene was before it. */
  private async record(command: Command, quiet = false): Promise<string | void> {
    if (COMMANDS[command.name].once) return this.perform(command, quiet);
    const names = namesOf(this.context);
    // This is in line for the engine before the command is, so nothing has changed yet. Waiting for
    // it here would hold up downloads while the engine starts.
    const before = this.context.engine().then(
      (engine) => save(engine, names),
      () => null,
    );
    let output: string | void;
    try {
      output = await this.perform(command, quiet);
    } catch (error) {
      await this.release(await before);
      throw error;
    }
    const saved = await before;
    const engine = saved && (await this.context.engine());
    const movedCamera = !!engine && !isSame(saved.camera, engine.getView());
    const recorded = { command, ...(saved && keepsCamera(command) ? { from: saved.camera } : {}) };
    // What came before this is no longer needed to rebuild the scene, and neither is this.
    const fresh = command.name === 'reinitialize';
    await this.push({
      commands: fresh ? [] : [recorded],
      ...(fresh ? { fresh, title: command.name } : {}),
      quiet,
      before: saved,
      movedCamera,
    });
    return output;
  }

  private async push(step: Step): Promise<void> {
    for (const { before, after } of this.undone) {
      await this.release(before);
      await this.release(after);
    }
    this.undone = [];
    this.steps.push(step);
    this.blank ??= step.before;
    const old = this.steps.at(-1 - MOST_STEPS_BACK);
    if (old?.before) {
      await this.release(old.before);
      old.before = null;
    }
    this.historyChanged();
  }

  private perform(command: Command, quiet = false): Promise<string | void> {
    const spec = COMMANDS[command.name] as CommandSpec<typeof command.name>;
    const context = quiet ? { ...this.context, progress: () => {} } : this.context;
    return spec.run(context, command.args as never);
  }

  private async undo(steps: number): Promise<string> {
    const taken: string[] = [];
    this.context.player.stop();
    for (let i = 0; i < steps; i++) {
      const step = this.steps.at(-1);
      if (!step?.before) {
        if (i > 0) break;
        throw new CommandError(
          step ? 'Heme can’t go back any further.' : 'There is nothing to undo.',
        );
      }
      const engine = await this.context.engine();
      const after = save(engine, namesOf(this.context));
      await this.goTo(step.before, step.movedCamera);
      this.steps.pop();
      this.undone.push({ ...step, before: step.before, after });
      taken.push(describe(step));
    }
    this.historyChanged();
    return `Took back ${taken.join('; ')}`;
  }

  private async redo(steps: number): Promise<string> {
    const again: string[] = [];
    this.context.player.stop();
    for (let i = 0; i < steps; i++) {
      const step = this.undone.at(-1);
      if (!step) {
        if (i > 0) break;
        throw new CommandError('There is nothing to redo.');
      }
      const { after, ...done } = step;
      await this.goTo(after, step.movedCamera);
      this.undone.pop();
      await this.release(after);
      this.steps.push(done);
      again.push(describe(step));
    }
    this.historyChanged();
    return `Did ${again.join('; ')} again`;
  }

  private async goTo({ scene, names }: Saved, camera: boolean): Promise<void> {
    await (await this.context.engine()).restore(scene, { camera });
    for (const kind of ['colors', 'scenes', 'views'] as const) {
      const map = this.context[kind] as Map<string, unknown>;
      map.clear();
      for (const [name, value] of names[kind]) map.set(name, value);
    }
  }

  private async release(saved: Saved | null): Promise<void> {
    if (saved && saved !== this.blank) (await this.context.engine()).release(saved.scene);
  }

  private historyChanged(): void {
    const [step, undone] = [this.steps.at(-1), this.undone.at(-1)];
    this.events.onHistory?.({
      undo: step?.before ? describe(step) : null,
      redo: undone ? describe(undone) : null,
    });
  }

  // ── The log ──────────────────────────────────────────────────────────────

  /** Report a mistake that happened outside any command. */
  report(error: unknown): void {
    this.fail(error);
  }

  private fail(error: unknown, where = ''): void {
    const known =
      error instanceof FileError ||
      error instanceof CommandError ||
      error instanceof EngineError ||
      error instanceof DownloadError ||
      error instanceof MovieError ||
      error instanceof SessionError;
    if (!known) console.error(error);
    this.log(
      'error',
      where +
        (known
          ? error.message
          : `Something went wrong: ${error instanceof Error ? error.message : error}`),
    );
  }

  private log(kind: LogEntry['kind'], text: string): void {
    this.events.onLog({ id: this.nextId++, kind, text });
  }
}

/** The same for commands that differ only in the value they set. */
const kindOf = ({ name, args }: Command) =>
  formatCommand({ name, args: { ...args, value: '' } } as Command);

const describe = ({ title, commands }: Step) =>
  title ?? commands.map(({ command }) => formatCommand(command)).join('; ');

/** Whether where the camera is becomes part of what it does. */
const keepsCamera = ({ name, args }: Command): boolean =>
  // Storing or updating, however short it was typed.
  (name === 'scene' || name === 'view') && /^\s*[su]/i.test(args.action ?? '');

const isSame = (a: CameraView, b: CameraView) => JSON.stringify(a) === JSON.stringify(b);

const save = (engine: Engine, names: Names): Saved => ({
  scene: engine.snapshot(),
  camera: engine.getView(),
  names,
});

const namesOf = ({ colors, scenes, views }: Names): Names => ({
  colors: new Map(colors),
  scenes: new Map(scenes),
  views: new Map(views),
});
