import { type Accessor, createSignal } from 'solid-js';
import type { ObjectSummary } from '../engine';

interface Scene {
  objects(): readonly ObjectSummary[];
  /** States a second. */
  frameRate(): number;
  /** Show a state, after whatever is still being done. */
  show(name: string, state: number): Promise<boolean>;
}

/** Steps objects through their states, over and over, as PyMOL's `mplay` does. */
export class Player {
  /** The names of the objects that are playing. */
  readonly playing: Accessor<readonly string[]>;
  private readonly setPlaying: (names: readonly string[]) => void;
  private names: readonly string[] = [];
  private running = false;

  constructor(private readonly scene: Scene) {
    const [playing, setPlaying] = createSignal<readonly string[]>([]);
    this.playing = playing;
    this.setPlaying = (names) => {
      this.names = names;
      setPlaying(names);
    };
  }

  play(names: readonly string[]): void {
    this.setPlaying([...new Set([...this.names, ...names])]);
    if (!this.running) void this.run();
  }

  isPlaying(name: string): boolean {
    return this.names.includes(name);
  }

  /** Stop the objects that are named, or all. */
  stop(names?: readonly string[]): void {
    this.setPlaying(names ? this.names.filter((name) => !names.includes(name)) : []);
  }

  private async run(): Promise<void> {
    this.running = true;
    while (this.names.length > 0) {
      const started = performance.now();
      const able = this.scene.objects().filter(({ states, allStates }) => states > 1 && !allStates);
      const now = able.filter(({ name }) => this.names.includes(name));
      // Some may be gone since, or have another name.
      if (now.length < this.names.length) this.setPlaying(now.map(({ name }) => name));
      for (const { name, state, states } of now) {
        if (!(await this.scene.show(name, (state % states) + 1))) this.stop([name]);
      }
      const wait = 1000 / this.scene.frameRate() - (performance.now() - started);
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait)));
    }
    this.running = false;
  }
}
