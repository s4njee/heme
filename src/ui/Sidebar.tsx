import { For, Show } from 'solid-js';
import { useApp } from '../state/app';
import { GALLERY } from './gallery';
import { ObjectPanel } from './ObjectPanel';
import { IconButton } from './primitives/Button';
import { ListRow } from './primitives/ListRow';

export function Sidebar(props: { onHome: () => void; onOpen: () => void; onHide: () => void }) {
  const app = useApp();
  return (
    <nav class="sidebar" aria-label="Structures">
      <header class="sidebar-bar">
        <h1>
          <button
            type="button"
            class="home"
            title="Close everything and start over. Undo brings it back."
            onClick={() => props.onHome()}
          >
            Heme
          </button>
        </h1>
        <IconButton icon="plus" label="Open structure" onClick={() => props.onOpen()} />
        <IconButton icon="sidebar" label="Hide sidebar" onClick={() => props.onHide()} />
      </header>
      <ObjectPanel />
      {/* The start screen shows the same ones, with pictures. */}
      <Show when={app.objects().length > 0}>
        <section aria-labelledby="examples-heading">
          <h2 id="examples-heading">Examples</h2>
          <ul>
            <For each={GALLERY}>
              {(example) => (
                <ListRow
                  icon="molecule"
                  name={example.name}
                  detail={example.id.toUpperCase()}
                  description={example.about}
                  onClick={() => void app.open(example.id)}
                />
              )}
            </For>
          </ul>
        </section>
      </Show>
    </nav>
  );
}
