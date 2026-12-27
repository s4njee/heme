import { onSettled, Show } from 'solid-js';
import { useApp } from '../state/app';
import { ColorLegend } from './ColorLegend';
import { ExportPanel } from './ExportPanel';
import { ModeBar } from './ModeBar';
import { ObjectOptions } from './ObjectOptions';
import { Button } from './primitives/Button';
import { Icon } from './primitives/Icon';
import type { Overlay } from './Toolbar';
import { ViewPanel } from './ViewPanel';
import { Welcome } from './Welcome';

export function Viewport(props: {
  overlay: Overlay | null;
  onCloseOverlay: () => void;
  onShowShortcuts: () => void;
}) {
  const app = useApp();
  let host!: HTMLDivElement;

  onSettled(() => app.mount(host));

  const failure = () => {
    const status = app.status();
    return status.kind === 'failed' ? status.message : null;
  };

  const isEmpty = () =>
    app.objects().length === 0 && !app.busy() && !failure() && !app.contextLost();

  return (
    <section class="viewport" aria-label="3D view" aria-busy={app.busy() ? 'true' : 'false'}>
      <div
        class="viewport-host"
        ref={host}
        role="application"
        aria-label="Scene. Arrow keys rotate it, and ? lists the other keys."
        tabindex={isEmpty() ? -1 : 0}
      />
      <Show when={failure()}>
        {(message) => (
          <div class="notice" role="alert">
            <p class="notice-title">The 3D view can’t start</p>
            <p>{message()}</p>
            <p>
              Try the current version of Chrome, Edge, Firefox or Safari, with hardware acceleration
              turned on in its settings.
            </p>
            <Button primary onClick={() => app.restart()}>
              Try again
            </Button>
          </div>
        )}
      </Show>
      <Show when={app.contextLost() && !failure()}>
        <div class="notice" role="alert">
          <p class="notice-title">The 3D view stopped</p>
          <p>The browser took back the graphics card. Your structures can be reloaded.</p>
          <Button primary onClick={() => app.restart()}>
            Reload the view
          </Button>
        </div>
      </Show>
      <Show when={isEmpty()}>
        <Welcome />
      </Show>
      <Show when={app.objects().length > 0}>
        <button
          type="button"
          class="button reset-view"
          title="Show everything again, the right way up (R)"
          onClick={() => void app.do({ name: 'reset', args: {} })}
        >
          <Icon name="fit" />
          Reset view
        </button>
      </Show>
      <ObjectOptions />
      <ColorLegend />
      <ModeBar />
      <Show when={props.overlay === 'view' && !isEmpty()}>
        <ViewPanel onClose={props.onCloseOverlay} onShowShortcuts={props.onShowShortcuts} />
      </Show>
      <Show when={props.overlay === 'export' && !isEmpty()}>
        <ExportPanel onClose={props.onCloseOverlay} />
      </Show>
      <div class="progress" role="status">
        <Show when={app.busy() && !failure()}>
          <span class="spinner" aria-hidden="true" />
          {app.status().kind === 'starting'
            ? 'Starting the 3D view…'
            : app.activity() || 'Working…'}
        </Show>
      </div>
    </section>
  );
}
