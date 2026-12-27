import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { useApp } from '../../state/app';
import { type Learning, type Topic, TOPICS } from '../../state/learn';
import { IconButton } from '../primitives/Button';
import { AminoAcids } from './AminoAcids';
import { GlossaryView } from './GlossaryView';
import { Levels } from './Levels';
import { ResidueCard } from './ResidueCard';
import { Sites } from './Sites';
import { StructureFacts } from './StructureFacts';
import { Tours } from './Tours';

const NAMES = Object.entries(TOPICS) as [Topic, string][];
/** These are about a structure; the rest stand on their own. */
const OF_A_STRUCTURE: readonly Topic[] = ['about', 'levels', 'sites'];

/** What a student can read about what is on screen, next to the 3D view (Epic 13). */
export function LearnPanel(props: { shown: Learning }) {
  const app = useApp();
  const objects = createMemo(() => app.objects().filter(({ enabled }) => enabled));
  /** What the topics about a structure are about: the object of the selection, or the first one. */
  const object = createMemo(() => {
    const named = objects().find(({ name }) => props.shown.item.startsWith(name));
    return named?.name ?? objects()[0]?.name ?? '';
  });
  return (
    <aside class="analysis learn" aria-label="Learn">
      <header class="analysis-bar">
        <select
          aria-label="Learn about"
          value={props.shown.topic}
          onChange={(event) => app.learn(event.currentTarget.value as Topic)}
        >
          <For each={NAMES}>
            {([name, label]) => (
              <option value={name} selected={name === props.shown.topic}>
                {label}
              </option>
            )}
          </For>
        </select>
        <IconButton icon="close" label="Close Learn" onClick={() => app.learn(null)} />
      </header>
      <div class="analysis-body">
        <Show
          when={object() || !OF_A_STRUCTURE.includes(props.shown.topic)}
          fallback={<p>Open a structure first.</p>}
        >
          <Switch>
            <Match when={props.shown.topic === 'about'}>
              <StructureFacts object={object()} />
            </Match>
            <Match when={props.shown.topic === 'residue'}>
              <ResidueCard item={props.shown.item} />
            </Match>
            <Match when={props.shown.topic === 'amino_acids'}>
              <AminoAcids item={props.shown.item} />
            </Match>
            <Match when={props.shown.topic === 'levels'}>
              <Levels object={object()} item={props.shown.item} />
            </Match>
            <Match when={props.shown.topic === 'sites'}>
              <Sites object={object()} />
            </Match>
            <Match when={props.shown.topic === 'tour' || props.shown.topic === 'worksheet'}>
              <Tours item={props.shown.item} worksheet={props.shown.topic === 'worksheet'} />
            </Match>
            <Match when={props.shown.topic === 'glossary'}>
              <GlossaryView item={props.shown.item} />
            </Match>
          </Switch>
        </Show>
      </div>
    </aside>
  );
}
