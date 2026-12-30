import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { Recorded } from '../../src/commands/types';
import { parseCommand } from '../../src/commands/parser';
import { FileShelf } from '../../src/data/files';
import type { CameraView } from '../../src/engine';
import {
  fromFile,
  fromLink,
  hasSession,
  read,
  type SavedSession,
  toFile,
  toLink,
  write,
} from '../../src/session/format';
import { needsOurs, prepareSession } from '../../src/session/open';
import { takeSession } from '../../src/session/take';

const CAMERA: CameraView = {
  position: [1.123456789, -2, 100],
  target: [0, 0, 0],
  up: [0, 1, 0],
  radius: 20,
  clipping: { near: 5, far: -3.5 },
};
const FILE = {
  name: 'mine.pdb',
  object: 'mine',
  format: 'pdb',
  data: new TextEncoder().encode('ATOM é'),
} as const;
const SESSION: SavedSession = {
  commands: [{ text: 'load mine.pdb' }, { text: 'scene 001, store', from: CAMERA }],
  camera: { ...CAMERA, clipping: null },
  files: [FILE],
};
const recorded = (...texts: string[]): Recorded[] =>
  texts.map((text) => ({ command: parseCommand(text) }));

describe('session files', () => {
  it('come back as they were', async () => {
    const file = new Uint8Array(await (await toFile(SESSION)).arrayBuffer());
    expect([...file.subarray(0, 2)]).toEqual([0x1f, 0x8b]);
    expect(await fromFile(file)).toEqual(SESSION);
    // Without the compression they can be read and written by hand.
    expect(await fromFile(new TextEncoder().encode(write(SESSION)))).toEqual(SESSION);
  });

  it('from the first version can still be read', async () => {
    const file = await readFile(new URL('../fixtures/session-v1.heme', import.meta.url));
    const { commands, camera, files } = await fromFile(new Uint8Array(file));
    expect(commands.map(({ text }) => text)).toEqual([
      // Nothing shone or was blurred then, unless someone asked.
      'lamp off',
      'lens off',
      'fetch 4hhb',
      'scene overview, store',
      'show surface, chain A',
      'color marine, chain A',
      'scene chainA, store',
      'as sticks, resn HEM',
      'scene heme, store',
    ]);
    expect(commands[3]!.from?.radius).toBeCloseTo(37.97, 2);
    expect(camera?.clipping?.near).toBeCloseTo(13.37, 2);
    expect(files).toEqual([]);
  });

  it.each([
    ['', /isn’t a session/],
    ['[]', /isn’t a session/],
    ['{"heme":1}', /isn’t a session/],
    ['{"heme":3,"commands":[]}', /newer Heme/],
    ['{"heme":0,"commands":[]}', /isn’t a session/],
    ['{"heme":1,"commands":[3]}', /isn’t a session/],
    ['{"heme":1,"commands":[["scene a, store",[1,2]]]}', /isn’t a session/],
    ['{"heme":1,"commands":[],"camera":[0,0,"1",0,0,0,0,1,0,1]}', /isn’t a session/],
    [
      '{"heme":1,"commands":[],"files":[{"name":"a","object":"a","format":"exe","data":""}]}',
      /isn/,
    ],
    [
      '{"heme":1,"commands":[],"files":[{"name":"a","object":"a","format":"pdb","data":"€"}]}',
      /isn/,
    ],
  ])('refuse %s', (text, problem) => {
    expect(() => read(text)).toThrow(problem);
  });

  it('refuse a file that was cut off', async () => {
    const file = new Uint8Array(await (await toFile(SESSION)).arrayBuffer());
    await expect(fromFile(file.slice(0, 40))).rejects.toThrow(/isn’t a session/);
  });
});

describe('links', () => {
  const page = 'https://heme.test/app/?utm=1#/4hhb';
  const session = { ...SESSION, files: [] };

  it('hold the view, rounded to less than a pixel', async () => {
    const link = await toLink(session, page);
    expect(link).toMatch(/^https:\/\/heme\.test\/app\/#s=[\w-]+$/);
    expect(hasSession(new URL(link))).toBe(true);
    expect(hasSession(new URL(page))).toBe(false);
    const { commands, camera } = await fromLink(new URL(link));
    expect(commands.map(({ text }) => text)).toEqual(['load mine.pdb', 'scene 001, store']);
    expect(camera?.position).toEqual([1.1235, -2, 100]);
  });

  it('say so when they are cut off or blow up', async () => {
    const link = await toLink(session, page);
    await expect(fromLink(new URL(link.slice(0, -30)))).rejects.toThrow(/isn’t complete/);
    await expect(fromLink(new URL(`${page.split('#')[0]}#s=a%20b`))).rejects.toThrow(/complete/);
    const bomb = await toLink({ ...session, commands: [{ text: 'x'.repeat(3e6) }] }, page);
    expect(bomb.length).toBeLessThan(10_000);
    await expect(fromLink(new URL(bomb))).rejects.toThrow(/isn’t complete/);
  });
});

describe('what is saved', () => {
  it('leaves out moves of the camera and habits, and takes files along', () => {
    const shelf = new FileShelf();
    shelf.restore(FILE);
    const all = recorded(
      'load mine.pdb',
      'zoom chain A',
      'turn x, 20',
      'set mouse_mode, pymol',
      'set seq_view, on',
      'set field_of_view, 30',
      'color red',
    );
    const { commands, camera, files } = takeSession(all, CAMERA, shelf);
    expect(commands.map(({ text }) => text)).toEqual([
      'load mine.pdb',
      'set field_of_view, 30',
      'color red',
    ]);
    expect(camera).toBe(CAMERA);
    expect(files).toEqual([FILE]);
  });
});

describe('opening', () => {
  const texts = (commands: readonly Recorded[]) =>
    commands.map(({ command }) => Object.values(command.args).join(', '));

  it('gives a file another name if that is taken, and the object the same', async () => {
    const shelf = new FileShelf();
    await shelf.add(new File(['ATOM  other'], 'mine.pdb'), []);
    const { commands } = prepareSession(SESSION, shelf);
    const [name, object] = texts(commands)[0]!.split(', ');
    expect(name).not.toBe('mine.pdb');
    expect(object).toBe('mine');
    expect(new TextDecoder().decode(shelf.get(name!).data)).toBe('ATOM é');
  });

  it('only rebuilds: nothing in it saves, copies or runs', () => {
    const session = {
      ...SESSION,
      commands: ['png a.png', 'save all.pdb', 'movie a.gif', 'share', 'color red'].map((text) => ({
        text,
      })),
    };
    const { commands, problems } = prepareSession(session, new FileShelf());
    expect(commands.map(({ command }) => command.name)).toEqual(['color']);
    expect(problems).toEqual([]);
  });

  it('says what it doesn’t understand, and goes on', () => {
    const session = { ...SESSION, commands: [{ text: 'frobnicate' }, { text: 'color red' }] };
    const { commands, problems } = prepareSession(session, new FileShelf());
    expect(commands).toHaveLength(1);
    expect(problems[0]!.message).toMatch(/^frobnicate: /);
  });
});

describe('what only our own renderer can show', () => {
  const found = (text: string) =>
    needsOurs(text.split('; ').map((one) => ({ command: parseCommand(one) })));

  it('is found if it is still there, or there in a scene', () => {
    expect(found('fetch 4hhb; lamp')).toBe(true);
    expect(found('lamp resn HEM; color red')).toBe(true);
    expect(found('lamp; scene pocket, store; lamp off')).toBe(true);
    expect(found('fetch 4hhb; set lamp_brightness, 2')).toBe(false);
    expect(found('lamp; lamp off; scene all, store')).toBe(false);
    expect(found('look neon')).toBe(true);
    expect(found('look glass; lamp; lamp off')).toBe(true);
    expect(found('look glass; look off')).toBe(false);
    expect(found('lens resn HEM')).toBe(true);
    expect(found('lens; look neon; lens off; look off')).toBe(false);
    expect(found('hollows')).toBe(true);
    expect(found('hollows; hollows off')).toBe(false);
    expect(found('field')).toBe(true);
    expect(found('field resn HEM; field off')).toBe(false);
    expect(found('density resn HEM')).toBe(false);
    expect(found('density resn HEM, style=mist')).toBe(true);
    expect(found('density resn HEM; contour mist')).toBe(true);
    expect(found('density resn HEM; contour mist; contour mesh')).toBe(false);
  });
});
