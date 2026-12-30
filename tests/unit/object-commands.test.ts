import { describe, expect, it, vi } from 'vitest';
import { CommandBus, type LogEntry } from '../../src/commands/bus';
import { parseLabel } from '../../src/commands/labels';
import { freeName, namesIn, objectsIn } from '../../src/commands/names';
import type { ObjectSummary, SelectionSummary } from '../../src/engine';
import { entriesOf, moveBy, moveNextTo } from '../../src/state/arrange';
import { Player } from '../../src/state/player';
import { fakeContext } from './fake-context';

type Listed = Pick<ObjectSummary, 'name' | 'group' | 'states' | 'allStates'>;
const object = (name: string, group: string | null = null, states = 1): Listed => ({
  name,
  group,
  states,
  allStates: false,
});

/** a and b on their own, c and d in a group, and an ensemble. */
const OBJECTS = [
  object('a'),
  object('c', 'pair'),
  object('d', 'pair'),
  object('b'),
  object('nmr', null, 10),
];

function setup() {
  const engine = {
    objects: vi.fn(() => OBJECTS),
    selections: vi.fn(() => [{ name: 'site' }] as SelectionSummary[]),
    remove: vi.fn(async () => {}),
    removeAtoms: vi.fn(async () => 221),
    create: vi.fn(async (name: string) => ({ name, atoms: 43, chainCount: 0 })),
    rename: vi.fn(),
    setGroup: vi.fn(),
    order: vi.fn(),
    setEnabled: vi.fn(),
    setState: vi.fn(async () => {}),
    canGlide: vi.fn(() => false),
    setAllStates: vi.fn(async () => {}),
    configure: vi.fn(async () => {}),
    label: vi.fn(async () => 4),
  };
  const player = { play: vi.fn(), stop: vi.fn() };
  const log: LogEntry[] = [];
  const pending: number[] = [];
  const bus = new CommandBus(fakeContext(engine, { player }), {
    onLog: (entry) => log.push(entry),
    onPending: (n) => pending.push(n),
  });
  return { bus, engine, player, pending, last: () => log.at(-1)?.text, log };
}

describe('names of objects', () => {
  const scene = {
    objects: () => OBJECTS as ObjectSummary[],
    selections: () => [{ name: 'site' }] as SelectionSummary[],
    measurements: () => [],
    interactions: () => [],
    densities: () => [],
  };
  const names = (text: string) => objectsIn(scene, text).map(({ name }) => name);

  it('can be several, patterns, groups or all', () => {
    expect(names('b a')).toEqual(['b', 'a']);
    expect(names('pair')).toEqual(['c', 'd']);
    expect(names('NM*')).toEqual(['nmr']);
    expect(names('all')).toHaveLength(5);
    expect(names('a a pair c')).toEqual(['a', 'c', 'd']);
    expect(() => names('site')).toThrow('no object called “site”');
    expect(() => names('nmt')).toThrow('Did you mean “nmr”?');
    expect(namesIn(scene, 'site a')).toEqual(['site', 'a']);
  });
  it('get a number when they are taken', () => {
    expect(freeName('4hhb', [])).toBe('4hhb');
    expect(freeName('4hhb', ['4HHB'])).toBe('4hhb_2');
    expect(freeName('4hhb_2', ['4hhb', '4hhb_2'])).toBe('4hhb_3');
  });
});

describe('commands for objects', () => {
  it('make, move and remove atoms', async () => {
    const { bus, engine, last } = setup();
    await bus.run('create site2, a and resn HEM');
    expect(engine.create).toHaveBeenLastCalledWith('site2', 'a and resn HEM', { move: false });
    expect(last()).toBe('site2: 43 atoms');
    await bus.run('extract chain, a, 3');
    // “chain” means something in selections, so an object can't be called that.
    expect(engine.create).toHaveBeenLastCalledWith('chain_', 'a', { move: true, state: 3 });
    await bus.run('remove solvent');
    expect(last()).toBe('Removed 221 atoms.');
    expect(await bus.run('remove')).toBe(false);
  });
  it('delete objects, groups and selections', async () => {
    const { bus, engine } = setup();
    await bus.run('delete pair site');
    expect(engine.remove.mock.calls.flat()).toEqual(['c', 'd', 'site']);
    expect(await bus.run('delete x')).toBe(false);
  });
  it('turn groups on and off as a whole', async () => {
    const { bus, engine } = setup();
    await bus.run('disable pair; enable site; disable a b');
    expect(engine.setEnabled.mock.calls).toEqual([
      ['pair', false],
      ['site', true],
      ['a', false],
      ['b', false],
    ]);
  });
  it('rename, group and order them', async () => {
    const { bus, engine } = setup();
    await bus.run('set_name a, my protein');
    expect(engine.rename).toHaveBeenLastCalledWith('a', 'my_protein');
    await bus.run('group pair, a');
    expect(engine.setGroup).toHaveBeenLastCalledWith(['a'], 'pair');
    await bus.run('ungroup pair');
    expect(engine.setGroup).toHaveBeenLastCalledWith(['c', 'd'], null);
    await bus.run('order b a, yes, top');
    expect(engine.order).toHaveBeenLastCalledWith(['a', 'b'], 'top');
    await bus.run('order b pair');
    expect(engine.order).toHaveBeenLastCalledWith(['b', 'c', 'd'], 'current');
  });
  it('label them', async () => {
    const { bus, engine, last } = setup();
    await bus.run('label resn HEM, resn+" "+resi');
    const parts = [{ property: 'resn' }, { text: ' ' }, { property: 'resi' }];
    expect(engine.label).toHaveBeenLastCalledWith('resn HEM', parts);
    expect(last()).toBe('4 labels');
    await bus.run('label');
    expect(engine.label).toHaveBeenLastCalledWith('', []);
  });
});

it('reads label expressions as PyMOL writes them', () => {
  expect(parseLabel('name')).toEqual([{ property: 'name' }]);
  const dashed = [{ property: 'resn' }, { text: '-' }, { property: 'resi' }];
  expect(parseLabel('"%s-%s" % (resn, resi)')).toEqual(dashed);
  expect(parseLabel("resn+'-'+resi")).toEqual(dashed);
  expect(parseLabel('"active site"')).toEqual([{ text: 'active site' }]);
  expect(parseLabel('"B = %.1f" % b')).toEqual([{ text: 'B = ' }, { property: 'b' }]);
  expect(() => parseLabel('resname')).toThrow('Put other text in quotes');
  expect(() => parseLabel('"%s %s" % resn')).toThrow('room for 2 values, but there are 1');
});

describe('states that play', () => {
  it('are started and stopped by commands that aren’t repeated later', async () => {
    const { bus, engine, player } = setup();
    await bus.run('mplay');
    expect(player.play).toHaveBeenLastCalledWith(['nmr']);
    expect(await bus.run('mplay a')).toBe(false);
    await bus.run('set movie_fps, 20; mstop');
    expect(engine.configure).toHaveBeenLastCalledWith({ frameRate: 20 });
    expect(player.stop).toHaveBeenLastCalledWith(undefined);
    expect(bus.history.map(({ name }) => name)).toEqual(['set']);
    await bus.run('set all_states, on');
    expect(engine.setAllStates).toHaveBeenLastCalledWith('nmr', true);
  });

  it('take steps that aren’t logged, of which the history has the last', async () => {
    const { bus, engine, log, pending } = setup();
    const step = (value: string, selection: string) =>
      bus.quietly({ name: 'set', args: { name: 'state', value, selection } });
    await bus.run('set state, 5, nmr');
    const before = log.length;
    pending.length = 0;
    await Promise.all([step('6', 'nmr'), step('2', 'a'), step('7', 'nmr'), step('3', 'a')]);
    expect(engine.setState).toHaveBeenCalledTimes(5);
    expect(log).toHaveLength(before);
    expect(pending).toEqual([]);
    const values = bus.history.map(({ args }) => ('value' in args ? args.value : ''));
    expect(values).toEqual(['5', '7', '3']);
  });

  it('go round until they are stopped, or their object is gone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let objects = [object('nmr', null, 3), object('other', null, 2)].map((one) => ({
      ...one,
      state: 1,
    })) as ObjectSummary[];
    const shown: string[] = [];
    const player = new Player({
      objects: () => objects,
      frameRate: () => 10,
      async show(name, state) {
        shown.push(`${name} ${state}`);
        objects = objects.map((one) => (one.name === name ? { ...one, state } : one));
        return true;
      },
    });
    player.play(['nmr']);
    await vi.advanceTimersByTimeAsync(350);
    expect(shown).toEqual(['nmr 2', 'nmr 3', 'nmr 1', 'nmr 2']);
    player.play(['other']);
    await vi.advanceTimersByTimeAsync(100);
    expect(shown.slice(4)).toEqual(['nmr 3', 'other 2']);
    objects = objects.filter(({ name }) => name !== 'nmr');
    await vi.advanceTimersByTimeAsync(100);
    player.stop(['other']);
    const { length } = shown;
    await vi.advanceTimersByTimeAsync(500);
    expect(shown).toHaveLength(length);
    vi.useRealTimers();
  });
});

describe('the order of the panel', () => {
  const at = (name: string) => ({ kind: 'object', name }) as const;
  const pair = { kind: 'group', name: 'pair' } as const;
  const text = (commands: readonly { name: string; args: object }[] | null) =>
    commands?.map(({ name, args }) => `${name} ${Object.values(args).join(', ')}`);

  it('has groups where their first member is', () => {
    expect(entriesOf(OBJECTS).map(({ name }) => name)).toEqual(['a', 'pair', 'b', 'nmr']);
  });
  it('changes by as short a command as will do', () => {
    expect(text(moveNextTo(at('a'), at('b'), 'after', OBJECTS))).toEqual(['order pair b a']);
    expect(text(moveNextTo(at('nmr'), at('b'), 'before', OBJECTS))).toEqual(['order nmr b']);
    expect(text(moveNextTo(at('d'), at('c'), 'before', OBJECTS))).toEqual(['order d c']);
    expect(moveNextTo(at('a'), pair, 'before', OBJECTS)).toEqual([]);
  });
  it('takes objects into groups and out of them', () => {
    expect(text(moveNextTo(at('a'), pair, 'into', OBJECTS))).toEqual(['group pair, a']);
    expect(text(moveNextTo(at('a'), at('d'), 'before', OBJECTS))).toEqual([
      'group pair, a',
      'order c a d',
    ]);
    expect(text(moveNextTo(at('d'), at('a'), 'before', OBJECTS))).toEqual([
      'ungroup d',
      'order d a pair b nmr',
    ]);
    // A group goes next to the whole of another.
    expect(moveNextTo(pair, at('c'), 'after', OBJECTS)).toEqual([]);
  });
  it('moves one step at a time', () => {
    expect(text(moveBy(pair, 1, OBJECTS))).toEqual(['order b pair']);
    expect(text(moveBy(at('b'), -1, OBJECTS))).toEqual(['order b pair']);
    expect(moveBy(at('a'), -1, OBJECTS)).toBeNull();
    expect(moveBy(at('d'), 1, OBJECTS)).toBeNull();
  });
});
