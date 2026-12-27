import { createSignal, For, Show } from 'solid-js';
import { type SceneEntry, useApp } from '../state/app';
import { IconButton } from './primitives/Button';
import { MenuButton } from './primitives/Menu';

/** The stored scenes, in the order of “scene next” and of movies. Drag them to change that. */
export function SceneStrip() {
  const app = useApp();
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [dragged, setDragged] = createSignal<string | null>(null);
  const [over, setOver] = createSignal<string | null>(null);
  const keys = () => app.scenes().map(({ key }) => key);

  const scene = (key: string, action?: string) =>
    void app.do({ name: 'scene', args: { key, ...(action ? { action } : {}) } });
  const place = (key: string, at: number) => {
    const order = keys();
    const from = order.indexOf(key);
    if (from < 0 || at === from || at < 0 || at >= order.length) return;
    order.splice(at, 0, ...order.splice(from, 1));
    void app.do({ name: 'scene_order', args: { names: order.join(' ') } });
  };
  const rename = (key: string, new_key: string) => {
    // Leaving the field also ends it, after Enter or Escape did.
    if (renaming() !== key) return;
    setRenaming(null);
    if (new_key.trim() === '' || new_key.trim() === key) return;
    void app.do({ name: 'scene', args: { key, action: 'rename', new_key: new_key.trim() } });
  };
  const menu = (key: string) => {
    const at = keys().indexOf(key);
    return [
      {
        label: 'Update',
        detail: 'Keep what is on screen now',
        onSelect: () => scene(key, 'store'),
      },
      { label: 'Rename', onSelect: () => setRenaming(key) },
      ...(at > 0 ? [{ label: 'Move left', onSelect: () => place(key, at - 1) }] : []),
      ...(at < keys().length - 1
        ? [{ label: 'Move right', onSelect: () => place(key, at + 1) }]
        : []),
      { label: 'Delete', danger: true, onSelect: () => scene(key, 'delete') },
    ];
  };

  return (
    <section class="scene-strip" aria-label="Scenes">
      <ol>
        <For each={app.scenes()} keyed={(one: SceneEntry) => one.key}>
          {(entry) => {
            const key = () => entry().key;
            return (
              <li
                class={{ current: entry().current, over: over() === key() && dragged() !== key() }}
                draggable={renaming() === key() ? 'false' : 'true'}
                onDragStart={(event) => {
                  setDragged(key());
                  event.dataTransfer!.effectAllowed = 'move';
                  event.dataTransfer!.setData('text/plain', key());
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
                onDragOver={(event) => {
                  if (dragged() === null) return;
                  event.preventDefault();
                  setOver(key());
                }}
                onDrop={(event) => {
                  const moved = dragged();
                  if (moved === null) return;
                  event.preventDefault();
                  place(moved, keys().indexOf(key()));
                }}
              >
                <button
                  type="button"
                  class="scene-picture"
                  aria-label={`Scene ${key()}`}
                  aria-current={entry().current ? 'true' : undefined}
                  onClick={() => scene(key())}
                >
                  <Show when={entry().picture}>
                    <img src={entry().picture} alt="" draggable="false" />
                  </Show>
                </button>
                <div class="scene-name">
                  <Show when={renaming() === key()} fallback={<span title={key()}>{key()}</span>}>
                    <input
                      type="text"
                      aria-label={`New name for scene ${key()}`}
                      value={key()}
                      spellcheck="false"
                      ref={(input) =>
                        // The menu gives the focus back to its button when it closes.
                        requestAnimationFrame(() => input.select())
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') rename(key(), event.currentTarget.value);
                        else if (event.key === 'Escape') setRenaming(null);
                      }}
                      onBlur={(event) => rename(key(), event.currentTarget.value)}
                    />
                  </Show>
                  <MenuButton label={`Options for scene ${key()}`} items={menu(key())} />
                </div>
              </li>
            );
          }}
        </For>
      </ol>
      <IconButton
        icon="plus"
        label="Store a scene"
        onClick={() => void app.do({ name: 'scene', args: { key: 'new', action: 'store' } })}
      />
    </section>
  );
}
