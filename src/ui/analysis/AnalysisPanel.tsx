import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import { ANALYSES, type Analysis, scopesOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { IconButton } from '../primitives/Button';
import { CloseUp } from './CloseUp';
import { Compare } from './Compare';
import { CompositionView } from './CompositionView';
import { ContactMap } from './ContactMap';
import { Density } from './Density';
import { Ensemble } from './Ensemble';
import { InteractionList } from './InteractionList';
import { Ramachandran } from './Ramachandran';
import { ScopeSelect } from './ScopeSelect';
import { Areas, BFactors, Disulfides } from './Values';

/** These have choices of their own. */
const UNSCOPED: readonly Analysis[] = ['closeup', 'density', 'compare', 'ensemble'];
const NAMES = Object.entries(ANALYSES) as [Analysis, string][];

/** What can be found out about the structures, next to the 3D view and linked with it. */
export function AnalysisPanel(props: { shown: Analysis }) {
  const app = useApp();
  const [chosen, setChosen] = createSignal('');
  const scopes = createMemo(() => scopesOf(app.objects(), app.selections()));
  /** What was chosen can be gone by now. */
  const scope = () => (scopes().some(({ selection }) => selection === chosen()) ? chosen() : '');
  return (
    <aside class="analysis" aria-label="Analysis">
      <header class="analysis-bar">
        <select
          aria-label="Analysis"
          value={props.shown}
          onChange={(event) => app.analyse(event.currentTarget.value as Analysis)}
        >
          <For each={NAMES}>
            {([name, label]) => (
              <option value={name} selected={name === props.shown}>
                {label}
              </option>
            )}
          </For>
        </select>
        <IconButton icon="close" label="Close analysis" onClick={() => app.analyse(null)} />
      </header>
      <div class="analysis-body">
        <Show
          when={app.objects().some(({ enabled }) => enabled)}
          fallback={<p>Open a structure first.</p>}
        >
          <Show when={!UNSCOPED.includes(props.shown)}>
            <label class="scope">
              <span>Of</span>
              <ScopeSelect
                label="Of which part"
                scopes={scopes()}
                value={scope()}
                onChange={setChosen}
              />
            </label>
          </Show>
          <Switch>
            <Match when={props.shown === 'closeup'}>
              <CloseUp />
            </Match>
            <Match when={props.shown === 'interactions'}>
              <InteractionList selection={scope()} scopes={scopes()} />
            </Match>
            <Match when={props.shown === 'density'}>
              <Density scopes={scopes()} />
            </Match>
            <Match when={props.shown === 'ramachandran'}>
              <Ramachandran selection={scope()} />
            </Match>
            <Match when={props.shown === 'b_factor'}>
              <BFactors selection={scope()} />
            </Match>
            <Match when={props.shown === 'area'}>
              <Areas selection={scope()} />
            </Match>
            <Match when={props.shown === 'contacts'}>
              <ContactMap selection={scope()} />
            </Match>
            <Match when={props.shown === 'disulfides'}>
              <Disulfides selection={scope()} />
            </Match>
            <Match when={props.shown === 'composition'}>
              <CompositionView selection={scope()} />
            </Match>
            <Match when={props.shown === 'compare'}>
              <Compare />
            </Match>
            <Match when={props.shown === 'ensemble'}>
              <Ensemble />
            </Match>
          </Switch>
        </Show>
      </div>
    </aside>
  );
}
