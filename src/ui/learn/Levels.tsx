import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  type Level,
  LEVEL_ABOUT,
  LEVEL_NAMES,
  LEVELS,
  levelCommands,
  levelText,
} from '../../learn/levels';
import { useApp } from '../../state/app';
import { ask } from '../analysis/asked';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { Term } from './Term';

const isLevel = (name: string): name is Level => (LEVELS as readonly string[]).includes(name);

/** Primary to quaternary, shown on the protein that is loaded (E13-S5). */
export function Levels(props: { object: string; item: string }) {
  const app = useApp();
  const [picked, setPicked] = createSignal<Level | null>(null);
  const level = (): Level => picked() ?? (isLevel(props.item) ? props.item : 'primary');
  const summary = () => app.objects().find(({ name }) => name === props.object) ?? null;
  const facts = createMemo(() => ask(app, (engine) => engine.entry(props.object)).value);
  const text = createMemo(() => levelText(level(), summary(), facts()));
  const show = (next: Level) => {
    setPicked(next);
    void app.run(levelCommands(next, props.object, facts()).join('\n'));
  };
  const at = () => LEVELS.indexOf(level());
  return (
    <section class="learn-part" aria-label="Levels of structure">
      <h3>Levels of structure</h3>
      <SegmentedControl
        label="Level of structure"
        value={level()}
        options={LEVELS.map((one) => ({ value: one, label: LEVEL_NAMES[one] }))}
        onChange={show}
      />
      <p class="learn-level-about">{LEVEL_ABOUT[level()]}</p>
      <For each={text()}>{(paragraph) => <p>{paragraph}</p>}</For>
      <Show when={level() === 'secondary'}>
        <p>
          <Term name="secondary-structure" /> is worked out from the geometry, not read from the
          file, so a borderline turn can be called either way.
        </p>
      </Show>
      <div class="learn-actions">
        <Button disabled={at() === 0} onClick={() => show(LEVELS[at() - 1]!)}>
          Back
        </Button>
        <Button
          primary
          disabled={at() === LEVELS.length - 1}
          onClick={() => show(LEVELS[at() + 1]!)}
        >
          {at() === LEVELS.length - 1
            ? 'Done'
            : `Next: ${LEVEL_NAMES[LEVELS[at() + 1]!].toLowerCase()}`}
        </Button>
      </div>
      <Show when={level() === 'secondary'}>
        <Button onClick={() => void app.run(`backbone_bonds ${props.object} and polymer`)}>
          Show the backbone hydrogen bonds
        </Button>
      </Show>
    </section>
  );
}
