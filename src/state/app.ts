import { type Accessor, createContext, createSignal, useContext, untrack } from 'solid-js';
import { CommandBus, type HistoryState, type LogEntry } from '../commands/bus';
import type { Vocabulary } from '../commands/complete';
import type { Command, CommandContext, SceneNote, ScriptOptions } from '../commands/types';
import { FileShelf, isScript, isSession } from '../data/files';
import {
  createEngine,
  type Engine,
  EngineError,
  type EngineEvents,
  type Pick,
  type RendererName,
} from '../engine';
import { createEncoder } from '../media/encoder';
import { fromFile, fromLink, hasSession, type SavedSession } from '../session/format';
import { needsOurs, prepareSession } from '../session/open';
import { type LastSession, SessionStore } from '../session/store';
import { takeSession } from '../session/take';
import { downloadFile } from '../ui/download';
import { copyPicture, copyText, makeThumbnail, savePicture } from '../ui/picture';
import { MOLECULE_PALETTE, VIEWPORT_BACKGROUND } from '../ui/theme/molecule-colors';
import type { Analysis } from './analysis';
import { isTopic, type Learning, type Topic, type Track } from './learn';
import { createEngineBridge, type EngineBridge } from './bridge';
import { codesInLink } from './link';
import { click, type Measuring, placeFor, START } from './measuring';
import { actionFor } from './picking';
import {
  readMouseMode,
  readRenderer,
  readSequence,
  rememberMouseMode,
  rememberRenderer,
  rememberSequence,
} from './preferences';
import { Player } from './player';
import { createRecent, type RecentEntry } from './recent';
import { isReload, readBorrowed, rememberBorrowed, tabId } from './tab';

export type EngineStatus =
  | { readonly kind: 'starting' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'failed'; readonly message: string };

/** What is on the Script tab. */
export interface Script {
  /** Of the file that it is from, or empty. */
  readonly name: string;
  readonly text: string;
  /** Goes up with each file that is opened. */
  readonly opened: number;
}

/** What the pointer does in the 3D view instead of selecting. */
export type Mode =
  | { readonly kind: 'measure'; readonly measuring: Measuring }
  /** Dragging a label moves it. */
  | { readonly kind: 'labels' };

/** A stored scene, as the strip shows it. */
export interface SceneEntry {
  readonly key: string;
  /** As a URL, or empty. */
  readonly picture: string;
  /** Whether it was stored or shown last. */
  readonly current: boolean;
  /** What to read at it, where someone narrated it (E13-S7). */
  readonly note?: SceneNote;
}

export interface Fitting {
  readonly mobile: string;
  readonly target: string;
}

/** Topics that stay open when a close-up begins. */
const READING: readonly Topic[] = ['residue', 'tour', 'worksheet'];

export interface App extends Omit<EngineBridge, 'connect'> {
  readonly status: Accessor<EngineStatus>;
  readonly log: Accessor<readonly LogEntry[]>;
  readonly busy: Accessor<boolean>;
  /** What a slow command is doing, or empty. */
  readonly activity: Accessor<string>;
  /** Entries opened before, latest first. Kept in this browser only. */
  readonly recent: Accessor<readonly RecentEntry[]>;
  /** The right click that asked for a menu, until it is closed. */
  readonly menu: Accessor<Pick | null>;
  readonly scenes: Accessor<readonly SceneEntry[]>;
  /** What was open when Heme was used last, until something else is. */
  readonly last: Accessor<LastSession | null>;
  /** Go on with that. */
  resume(): Promise<void>;
  /** Open what the address of the page asks for, or after a reload, what was there before. */
  follow(address: string): Promise<void>;
  /** Whether a movie is being made. */
  readonly filming: Accessor<boolean>;
  stopFilming(): void;
  /** Names of the objects whose states are playing. */
  readonly playing: Accessor<readonly string[]>;
  /** What undo and redo would do. */
  readonly steps: Accessor<HistoryState>;
  readonly script: Accessor<Script>;
  setScript(script: Script): void;
  openScript(file: File): Promise<void>;
  /** Run a whole script. The log says which line a mistake is in. */
  runScript(text: string, options: ScriptOptions): Promise<boolean>;
  /** The names that exist now, to complete what is typed. */
  vocabulary(): Vocabulary;
  closeMenu(): void;
  /** What the analysis panel shows, or null while it is closed. */
  readonly analysis: Accessor<Analysis | null>;
  analyse(what: Analysis | null): void;
  /** What the Learn panel shows, or null while it is closed (Epic 13). */
  readonly learning: Accessor<Learning | null>;
  learn(topic: Topic | null, item?: string): void;
  /** The lesson that narrated scenes belong to, for tours of your own. */
  readonly lesson: Accessor<string>;
  /** UniProt features to mark under the sequence (E13-S9). */
  readonly tracks: Accessor<readonly Track[]>;
  setTracks(tracks: readonly Track[]): void;
  /** Whether the first-run walkthrough is on screen (E13-S14). */
  readonly walking: Accessor<boolean>;
  walk(on: boolean): void;
  /** What was chosen to be aligned, as selections. Empty where nothing was. */
  readonly fitting: Accessor<Fitting>;
  setFitting(change: Partial<Fitting>): void;
  /** Null while clicks select, as they usually do. */
  readonly mode: Accessor<Mode | null>;
  setMode(mode: Mode | null): void;
  /** Start to measure by clicking, or go on with something else about it. */
  measure(change?: Partial<Measuring>): void;
  /**
   * Move the camera while a key or slider is held. Like dragging with the mouse, this isn't
   * logged. Anything that lasts is a command.
   */
  navigate(move: (engine: Engine) => unknown): void;
  /** Ask the engine something. What it says can change with `objects` and `selections`. */
  ask<T>(question: (engine: Engine) => T): T | undefined;
  /** Run a command from the interface. */
  do(command: Command): Promise<boolean>;
  /** Run typed text. */
  run(text: string): Promise<boolean>;
  /** Download an entry by its ID, or several separated by spaces. */
  open(code: string): Promise<boolean>;
  openFiles(files: Iterable<File>): Promise<void>;
  /** Start the 3D view in `host`. Returns how to stop it. */
  mount(host: HTMLElement): () => void;
  /** Throw the 3D view away, start a new one and rebuild the scene. */
  restart(): void;
  /** Who draws, and why it can't be our own renderer, if that was tried. */
  readonly renderer: Accessor<{ readonly name: RendererName; readonly trouble: string }>;
  /** Have another renderer draw everything that is there, from now on. */
  drawWith(name: RendererName): void;
  /** Do what only our own renderer can show, in that one. */
  doInOurs(command: Command): Promise<boolean>;
  /** Whether a movement can be anywhere between its states, or only at one of them. */
  canGlide(name: string): boolean;
  /** Hear where moving objects are. Returns how to stop that. */
  onGlide(listener: (at: EngineEvents['glide']) => void): () => void;
}

const LOG_LIMIT = 500;
/** How long a change can wait until it is saved. Someone can reload the page right after a command. */
const AUTOSAVE_MS = { command: 100, view: 1000 };

export function createApp(): App {
  const { connect, ...signals } = createEngineBridge();
  const [status, setStatus] = createSignal<EngineStatus>({ kind: 'starting' });
  const [renderer, setRenderer] = createSignal({ name: readRenderer(), trouble: '' });
  const [log, setLog] = createSignal<readonly LogEntry[]>([]);
  const [pending, setPending] = createSignal(0);
  const [activity, setActivity] = createSignal('');
  const [menu, setMenu] = createSignal<Pick | null>(null);
  const [steps, setSteps] = createSignal<HistoryState>({ undo: null, redo: null });
  const [script, setScript] = createSignal<Script>({ name: '', text: '', opened: 0 });
  const [mode, showMode] = createSignal<Mode | null>(null);
  const [analysis, setAnalysis] = createSignal<Analysis | null>(null);
  const [learning, setLearning] = createSignal<Learning | null>(null);
  const [lesson, setLesson] = createSignal('');
  const [tracks, setTracks] = createSignal<readonly Track[]>([]);
  const [walking, setWalking] = createSignal(false);
  const [fitting, setFitting] = createSignal<Fitting>({ mobile: '', target: '' });
  const [scenesShown, setScenes] = createSignal<readonly SceneEntry[]>([]);
  const [last, setLast] = createSignal<LastSession | null>(null);
  const [filming, setFilming] = createSignal(false);
  const recent = createRecent();
  const store = new SessionStore();
  const colors: CommandContext['colors'] = new Map();
  const scenes: CommandContext['scenes'] = new Map();
  const files = new FileShelf();

  let host: HTMLElement | undefined;
  let engine: PromiseWithResolvers<Engine> = pendingEngine();
  let stop = () => {};
  /** For what can't wait for the commands that are still to run. */
  let running: Engine | null = null;
  /** What the last close-up was of. */
  let looking = '';
  /** The same as the signal, which only changes a little later. */
  let current: Mode | null = null;
  let autosave = 0;
  let autosaveDue = 0;
  let opening = false;
  /** Whether our own renderer draws because of what is shown, and not because it was chosen. */
  let borrowed = false;
  /** Off after a session that lacks something was opened, until there is something new to keep. */
  let keeping = true;

  const player: Player = new Player({
    objects: () => running?.objects() ?? [],
    frameRate: () => running?.view().frameRate ?? 1,
    show: (name, state) =>
      bus.quietly(
        { name: 'set', args: { name: 'state', value: String(state), selection: name } },
        () => player.isPlaying(name),
      ),
  });
  const notes: CommandContext['notes'] = {
    picture: null,
    scene: null,
    filming: null,
    lesson: '',
  };

  /** Open the Learn panel, which closes the analysis one: they share the inspector. */
  function learn(topic: Topic | null, item = ''): void {
    setLearning(topic === null ? null : { topic, item });
    if (topic !== null) setAnalysis(null);
  }
  function analyse(what: Analysis | null): void {
    setAnalysis(what);
    if (what !== null) setLearning(null);
  }
  const bus: CommandBus = new CommandBus(
    {
      engine: () => engine.promise,
      files,
      background: VIEWPORT_BACKGROUND,
      colors,
      scenes,
      views: new Map(),
      notes,
      save: savePicture,
      copyPicture,
      copyText,
      thumbnail: makeThumbnail,
      download: (filename, content) =>
        downloadFile(
          filename,
          typeof content === 'string' ? new Blob([content], { type: 'text/plain' }) : content,
        ),
      page: () => window.location.href,
      async createEncoder(format, size) {
        const encoder = await createEncoder(format, size);
        setFilming(true);
        return encoder;
      },
      player,
      progress: setActivity,
      opened: recent.add,
      teach: (topic, item) => {
        if (isTopic(topic)) learn(topic, item);
      },
    },
    {
      onLog: (entry) => setLog((entries) => [...entries, entry].slice(-LOG_LIMIT)),
      onPending: (count) => {
        setPending(count);
        setActivity('');
        setFilming(false);
      },
      onHistory(state) {
        setSteps(state);
        if (state.undo !== null) setLast(null);
        setScenes(
          Array.from(scenes, ([key, { picture, note }]) => ({
            key,
            picture,
            current: key === notes.scene,
            ...(note ? { note } : {}),
          })),
        );
        setLesson(notes.lesson);
        if (!opening) keeping = true;
        keepSoon('command');
      },
    },
  );

  // ── Sessions ─────────────────────────────────────────────────────────────

  function keepSoon(why: keyof typeof AUTOSAVE_MS): void {
    const due = performance.now() + AUTOSAVE_MS[why];
    if (autosave && autosaveDue <= due) return;
    clearTimeout(autosave);
    autosaveDue = due;
    autosave = window.setTimeout(keepNow, AUTOSAVE_MS[why]);
  }

  function keepNow(): void {
    clearTimeout(autosave);
    autosave = 0;
    const recorded = bus.recorded();
    if (opening || !keeping || !running || recorded.length === 0) return;
    const names = running.objects().map(({ name }) => name);
    // Something that is empty isn't worth losing the last session for.
    if (names.length === 0) return;
    store
      .keep({
        session: takeSession(recorded, running.getView(), files),
        title: names.join(', '),
        time: Date.now(),
        tab: tabId(),
        address: window.location.hash,
      })
      .catch(() => {
        // The browser's storage can be full or turned off. Files and links work without it.
      });
  }

  /** What this page is known by: an address without anything in it counts too. */
  const here = () => window.location.hash || '#';

  /** What is opened at an address can also decide who draws. */
  async function openSession(
    name: string,
    session: Promise<SavedSession> | SavedSession,
    address = '',
  ) {
    try {
      const { camera, ...rest } = await session;
      const { commands, problems } = prepareSession({ camera, ...rest }, files);
      if (address) borrow(needsOurs(commands) ? address : '');
      opening = true;
      const worked = await bus.open(name, commands, camera);
      for (const problem of problems) bus.report(problem);
      keeping = worked && problems.length === 0;
    } catch (error) {
      bus.report(error);
    } finally {
      opening = false;
    }
    keepSoon('command');
  }

  function setMode(next: Mode | null): void {
    current = next;
    showMode(next);
    running?.dragLabels(next?.kind === 'labels');
    const measuring = next?.kind === 'measure' ? next.measuring : null;
    const clicked = measuring && measuring.clicked.map(({ expression }) => expression);
    // What was clicked can be gone since. There is nothing to mark then.
    running?.mark(clicked).catch(() => measure({ clicked: [] }));
  }

  function measure(change: Partial<Measuring> = {}): void {
    const now = current?.kind === 'measure' ? current.measuring : START;
    // What was clicked for one thing isn't meant for another.
    const again = change.kind || change.from ? { clicked: [], problem: '' } : {};
    setMode({ kind: 'measure', measuring: { ...now, ...again, ...change } });
  }

  function pick(event: Pick): void {
    if (current?.kind === 'measure' && event.button === 'left') {
      if (!event.atom || !running) return;
      const { measuring } = current;
      const { next, command } = click(measuring, placeFor(event.atom, measuring.from, running));
      setMode({ kind: 'measure', measuring: next });
      if (command) void bus.dispatch(command);
      return;
    }
    const view = signals.view();
    const action = view && actionFor(event, view, signals.selections(), signals.focused());
    if (action === 'menu') setMenu(event);
    else if (action) void bus.dispatch(action);
  }

  function start(target: HTMLElement, trouble = ''): void {
    let live = true;
    const { resolve, reject } = engine;
    setMode(null);
    setStatus({ kind: 'starting' });
    const name = trouble ? 'molstar' : chosen();
    setRenderer({ name, trouble });
    const options = {
      renderer: name,
      background: VIEWPORT_BACKGROUND,
      palette: MOLECULE_PALETTE,
      mouseMode: readMouseMode(),
      sequence: readSequence(),
      still: matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
    createEngine(target, options).then(
      (created) => {
        if (!live) return created.dispose();
        const disconnect = connect(created);
        const stops = [
          created.on('pick', pick),
          created.on('labelDrop', ({ target, offset }) => {
            const value = `[${offset.map((one) => one.toFixed(2)).join(', ')}]`;
            const name = 'label_placement_offset';
            void bus.dispatch({ name: 'set', args: { name, value, selection: target } });
          }),
          // A close-up comes with a list of what is around it.
          created.on('focus', (focus) => {
            const what = focus?.selections.join(' ') ?? '';
            // Whoever is reading a tour or a card and clicks a ligand goes on reading.
            const reading = READING.includes(untrack(learning)?.topic ?? 'about');
            if (what && what !== looking && !reading) analyse('closeup');
            looking = what;
          }),
          created.on('view', ({ mouseMode, sequence }) => {
            rememberMouseMode(mouseMode);
            rememberSequence(sequence);
            keepSoon('view');
          }),
        ];
        running = created;
        stop = () => {
          live = false;
          running = null;
          stops.forEach((stop) => stop());
          disconnect();
          created.dispose();
        };
        setStatus({ kind: 'ready' });
        resolve(created);
      },
      (error: unknown) => {
        if (!live) return;
        const known = error instanceof EngineError;
        // Mol* can draw on computers where our own renderer can't.
        if (known && error.code === 'webgpu-unavailable') return start(target, error.message);
        if (!known) console.error(error);
        const message = known
          ? error.message
          : 'The 3D view couldn’t load. Check your connection, then try again.';
        setStatus({ kind: 'failed', message });
        reject(known ? error : new EngineError('webgl-unavailable', message, { cause: error }));
      },
    );
    stop = () => {
      live = false;
    };
  }

  /** Who should draw. A link or a look doesn't change what was chosen for everything else. */
  const chosen = (): RendererName => (borrowed ? 'heme' : readRenderer());

  function restart(): void {
    if (!host) return;
    player.stop();
    const camera = running?.getView() ?? null;
    stop();
    engine = pendingEngine();
    host.replaceChildren();
    start(host);
    void bus.replay([...bus.recorded()], camera);
  }

  /** What is already open comes along, so that undo can go back to it from the link. */
  function borrow(link: string): void {
    const before = chosen();
    borrowed = link !== '';
    rememberBorrowed(link);
    if (chosen() !== before) restart();
  }

  /** Scripts are only shown: running one can replace everything that is there. */
  async function openScript(file: File): Promise<void> {
    try {
      const name = await files.addScript(file);
      setScript({ name, text: files.script(name), opened: script().opened + 1 });
    } catch (error) {
      bus.report(error);
    }
  }

  return {
    ...signals,
    scenes: scenesShown,
    last,
    async resume() {
      const before = last();
      if (before) await openSession(before.title, before.session, here());
    },
    async follow(address) {
      const url = new URL(address);
      // What an address without anything in it is remembered as.
      const link = url.hash || '#';
      const before = await store.last().catch(() => null);
      if (isReload() && before?.tab === tabId() && before.address === url.hash) {
        return openSession(before.title, before.session, readBorrowed() === link ? link : '');
      }
      const codes = codesInLink(url);
      if (hasSession(url)) await openSession('the link', fromLink(url), url.hash);
      else if (codes) await bus.dispatch({ name: 'fetch', args: { code: codes } });
      else if (bus.recorded().length === 0) setLast(before);
    },
    filming,
    stopFilming: () => notes.filming?.abort(),
    status,
    log,
    busy: () => pending() > 0,
    activity,
    recent: recent.entries,
    menu,
    playing: player.playing,
    steps,
    script,
    setScript: (next) => setScript(next),
    openScript,
    runScript: (text, options) => bus.runScript(text, options),
    vocabulary: () => ({
      objects: running?.objects() ?? [],
      selections: (running?.selections() ?? []).map(({ name }) => name),
      measurements: (running?.measurements() ?? []).map(({ name }) => name),
      interactions: (running?.interactions() ?? []).map(({ name }) => name),
      densities: (running?.densities() ?? []).map(({ name }) => name),
      colors: [...colors.keys()],
      scenes: [...scenes.keys()],
      ...files.names(),
    }),
    closeMenu: () => setMenu(null),
    analysis,
    analyse,
    learning,
    learn,
    lesson,
    tracks,
    setTracks: (next) => setTracks(next),
    walking,
    walk: (on) => setWalking(on),
    fitting,
    setFitting: (change) => setFitting((now) => ({ ...now, ...change })),
    mode,
    setMode,
    measure,
    navigate(move) {
      if (running) move(running);
    },
    ask: (question) => (running ? question(running) : undefined),
    do: (command) => bus.dispatch(command),
    run: (text) => bus.run(text),
    open: (code) => bus.dispatch({ name: 'fetch', args: { code } }),
    async openFiles(chosen) {
      for (const file of chosen) {
        if (isScript(file.name)) {
          await openScript(file);
          continue;
        }
        if (isSession(file.name)) {
          const data = file.arrayBuffer().then((data) => fromFile(new Uint8Array(data)));
          await openSession(file.name, data, here());
          continue;
        }
        try {
          const objects = signals.objects().map(({ name }) => name);
          const { name, object } = await files.add(file, objects);
          await bus.dispatch({ name: 'load', args: { filename: name, object } });
        } catch (error) {
          bus.report(error);
        }
      }
    },
    mount(target) {
      host = target;
      start(target);
      const leave = () => document.visibilityState === 'hidden' && keepNow();
      document.addEventListener('visibilitychange', leave);
      return () => {
        document.removeEventListener('visibilitychange', leave);
        clearTimeout(autosave);
        player.stop();
        stop();
        host = undefined;
        engine = pendingEngine();
      };
    },
    restart,
    renderer,
    canGlide: (name) => running?.canGlide(name) ?? false,
    onGlide: (listener) => running?.on('glide', listener) ?? (() => {}),
    doInOurs(command) {
      if (chosen() !== 'heme') borrow(here());
      return bus.dispatch(command);
    },
    drawWith(name) {
      borrowed = false;
      rememberBorrowed('');
      rememberRenderer(name);
      restart();
    },
  };
}

function pendingEngine(): PromiseWithResolvers<Engine> {
  const engine = Promise.withResolvers<Engine>();
  // Commands report the failure; without any, it shows in the viewport rather than the console.
  engine.promise.catch(() => {});
  return engine;
}

export const AppContext = createContext<App>();
export const useApp = (): App => useContext(AppContext);
