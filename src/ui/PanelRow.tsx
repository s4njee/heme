import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { Place } from '../state/arrange';
import { Icon, type IconName } from './primitives/Icon';

interface PanelRowProps {
  name: string;
  /** For screen readers, where the name alone isn't clear. */
  label?: string;
  /** Next to the name. Makes room for the menus while they are needed. */
  detail?: string;
  /** On a second line. */
  summary?: string;
  description?: string;
  icon?: 'eye' | 'select' | 'measure';
  /** How deep in the tree. */
  level?: number;
  on: boolean;
  onToggle: () => void;
  expanded?: boolean;
  onExpand?: () => void;
  renaming?: boolean;
  /** Null when nothing is to change. */
  onRename?: (name: string | null) => void;
  move?: {
    accepts: () => readonly Place[];
    onDrag: (on: boolean) => void;
    onDrop: (place: Place) => void;
  };
  menus: JSX.Element;
  /** Take it out of the scene. Always in sight, since the menus come only with the pointer. */
  remove?: { readonly label: string; readonly onRemove: () => void };
}

function iconFor(kind: PanelRowProps['icon'], on: boolean): IconName {
  if (kind === 'select') return 'fit';
  return kind === 'measure' ? 'ruler' : on ? 'eye' : 'eyeOff';
}

/** A row of the object panel: its name turns it on and off, and its menus do the rest. */
export function PanelRow(props: PanelRowProps) {
  const [place, setPlace] = createSignal<Place | null>(null);
  const placeAt = (event: DragEvent & { currentTarget: HTMLElement }): Place | null => {
    const places = props.move?.accepts() ?? [];
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientY - top) / height) * places.length);
    return places[Math.max(0, Math.min(at, places.length - 1))] ?? null;
  };
  return (
    <li
      class={[
        'panel-row',
        { dimmed: !props.on, 'has-summary': !!props.summary, 'has-remove': !!props.remove },
        place() ? `drop-${place()}` : '',
      ]}
      style={{ '--level': props.level ?? 0 }}
      draggable={props.move && !props.renaming ? 'true' : 'false'}
      onDragStart={(event) => {
        if (!props.move) return;
        event.dataTransfer?.setData('text/plain', props.name);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        props.move.onDrag(true);
      }}
      onDragEnd={() => props.move?.onDrag(false)}
      onDragOver={(event) => {
        const next = placeAt(event);
        setPlace(next);
        if (next) event.preventDefault();
      }}
      onDragLeave={() => setPlace(null)}
      onDrop={(event) => {
        const next = placeAt(event);
        setPlace(null);
        if (!next) return;
        event.preventDefault();
        props.move!.onDrop(next);
      }}
    >
      <Show when={props.onExpand} fallback={<span class="row-expander" />}>
        <button
          type="button"
          class="row-expander"
          aria-label={`${props.expanded ? 'Collapse' : 'Expand'} ${props.name}`}
          aria-expanded={props.expanded ? 'true' : 'false'}
          onClick={() => props.onExpand!()}
        >
          <Icon name="chevron" />
        </button>
      </Show>
      <Show
        when={props.renaming}
        fallback={
          <button
            type="button"
            class="row-main"
            aria-pressed={props.on ? 'true' : 'false'}
            aria-label={props.label}
            title={props.description}
            onClick={() => props.onToggle()}
          >
            <Icon name={iconFor(props.icon, props.on)} />
            <span class="row-name">{props.name}</span>
            <Show when={props.detail}>
              <span class="row-detail">{props.detail}</span>
            </Show>
            <Show when={props.summary}>
              <span class="row-summary">{props.summary}</span>
            </Show>
          </button>
        }
      >
        <NameField name={props.name} onDone={(name) => props.onRename?.(name)} />
      </Show>
      <div class="row-menus">{props.menus}</div>
      <Show when={props.remove}>
        {(remove) => (
          <button
            type="button"
            class="row-remove"
            aria-label={remove().label}
            title={`${remove().label}. Undo brings it back.`}
            onClick={() => remove().onRemove()}
          >
            <Icon name="close" />
          </button>
        )}
      </Show>
    </li>
  );
}

function NameField(props: { name: string; onDone: (name: string | null) => void }) {
  let done = false;
  const finish = (name: string | null) => {
    if (done) return;
    done = true;
    props.onDone(name?.trim() || null);
  };
  return (
    <input
      ref={(input) =>
        // The menu that asked for this gives the focus back to its button first.
        requestAnimationFrame(() => {
          input.focus();
          input.select();
        })
      }
      type="text"
      class="row-rename"
      aria-label={`New name for ${props.name}`}
      value={props.name}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finish(event.currentTarget.value);
        else if (event.key === 'Escape') finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
