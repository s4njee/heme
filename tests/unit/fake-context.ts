import { vi } from 'vitest';
import type { CommandContext } from '../../src/commands/types';
import { FileShelf } from '../../src/data/files';
import type { CameraView, Engine, Snapshot } from '../../src/engine';

export type FakeContext = Omit<CommandContext, 'session'>;

const CAMERA: CameraView = {
  position: [0, 0, 100],
  target: [0, 0, 0],
  up: [0, 1, 0],
  radius: 20,
  clipping: null,
};

/** What the bus and every command need, around an engine that has only what a test looks at. */
export function fakeContext(engine: object, more: Partial<FakeContext> = {}): FakeContext {
  const whole = {
    objects: () => [],
    selections: () => [],
    measurements: () => [],
    interactions: () => [],
    densities: () => [],
    snapshot: () => ({}) as Snapshot,
    release: () => {},
    restore: async () => {},
    getView: () => CAMERA,
    ...engine,
  };
  return {
    engine: async () => whole as unknown as Engine,
    files: new FileShelf(),
    background: 0,
    colors: new Map(),
    scenes: new Map(),
    views: new Map(),
    notes: { picture: null, scene: null, filming: null, lesson: '' },
    save: async () => ({ width: 1, height: 1 }),
    copyPicture: async () => ({ width: 1, height: 1 }),
    copyText: async () => true,
    thumbnail: async () => '',
    page: () => 'https://heme.test/',
    createEncoder: async () => {
      throw new Error('No encoder in this test.');
    },
    download: () => {},
    progress: () => {},
    player: { play: vi.fn(), stop: vi.fn() },
    opened: () => {},
    teach: () => {},
    ...more,
  };
}
