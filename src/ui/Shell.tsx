import { createEffect, createSignal, Errored, lazy, Loading, onSettled, Show } from 'solid-js';
import { again } from '../files';
import { AppContext, createApp } from '../state/app';
import { problemOf } from './analysis/asked';
import { AnalysisPanel } from './analysis/AnalysisPanel';
import { LearnNote } from './learn/LearnNote';
import { Walkthrough } from './learn/Walkthrough';
import { Console } from './Console';
import { ContextMenu } from './ContextMenu';
import { DropZone } from './DropZone';
import { OpenDialog } from './OpenDialog';
import { handleShortcut } from './shortcuts';
import { ShortcutsDialog } from './ShortcutsDialog';
import { SceneStrip } from './SceneStrip';
import { SequenceStrip } from './SequenceStrip';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { type Overlay, Toolbar } from './Toolbar';
import { Viewport } from './Viewport';
import { read, remember } from '../state/preferences';

/** The learning content is a chunk of its own: it is large, and not everyone opens it. */
const LearnPanel = lazy(() => again(() => import('./learn/LearnPanel')), { export: 'LearnPanel' });

const WALKED = 'walkthrough';

export function Shell() {
  const app = createApp();
  const [sidebar, setSidebar] = createSignal(true);
  const [console, setConsole] = createSignal(true);
  const [opening, setOpening] = createSignal(false);
  const [overlay, setOverlay] = createSignal<Overlay | null>(null);
  const [shortcuts, setShortcuts] = createSignal(false);

  onSettled(() => {
    const follow = () => {
      void app.follow(window.location.href);
    };
    follow();
    window.addEventListener('hashchange', follow);
    const press = (event: KeyboardEvent) =>
      handleShortcut(event, app, {
        showHelp: () => setShortcuts(true),
        focusPrompt() {
          setConsole(true);
          // The command line has to be there before it can have the focus.
          queueMicrotask(() => document.getElementById('prompt')?.focus());
        },
      });
    document.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('hashchange', follow);
      document.removeEventListener('keydown', press);
    };
  });
  createEffect(
    () => app.script().opened,
    (opened) => {
      if (opened > 0) setConsole(true);
    },
  );
  // The first structure someone opens is the moment the walkthrough is worth showing (E13-S14).
  createEffect(
    () => app.objects().length > 0,
    (loaded) => {
      if (loaded && read(WALKED) === null) app.walk(true);
    },
  );
  // Mistakes are explained in the log, so it has to be there.
  createEffect(
    () => app.log().at(-1)?.kind,
    (kind) => {
      if (kind === 'error') setConsole(true);
    },
  );

  /** Back to how Heme opens. What was there can be brought back with undo. */
  const goHome = () => {
    setOverlay(null);
    setConsole(true);
    app.analyse(null);
    app.learn(null);
    app.setMode(null);
    app.walk(false);
    // A link to a structure would open it again on the next visit.
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    if (app.objects().length > 0) void app.do({ name: 'reinitialize', args: {} });
  };

  return (
    <AppContext value={app}>
      <div class={['shell', { 'shell-wide': !sidebar() }]}>
        <Show when={sidebar()}>
          <Sidebar
            onHome={goHome}
            onOpen={() => setOpening(true)}
            onHide={() => setSidebar(false)}
          />
        </Show>
        <main class="panel">
          <Toolbar
            sidebar={sidebar()}
            onShowSidebar={() => setSidebar(true)}
            console={console()}
            onToggleConsole={() => setConsole((shown) => !shown)}
            overlay={overlay()}
            onToggleOverlay={(next) => setOverlay((shown) => (shown === next ? null : next))}
          />
          <div class="stage">
            <div class="stage-main">
              <Viewport
                overlay={overlay()}
                onCloseOverlay={() => setOverlay(null)}
                onShowShortcuts={() => setShortcuts(true)}
              />
              <Show when={app.scenes().length > 0 && app.objects().length > 0}>
                <SceneStrip />
              </Show>
              <Show when={app.view()?.sequence && app.objects().some(({ enabled }) => enabled)}>
                <SequenceStrip />
              </Show>
              <Show when={console()}>
                <Console onClose={() => setConsole(false)} />
              </Show>
            </div>
            <Show when={app.analysis()}>{(shown) => <AnalysisPanel shown={shown()} />}</Show>
            <Show when={app.learning()}>
              {(shown) => (
                <Errored fallback={(error) => <LearnNote alert text={problemOf(error())} />}>
                  <Loading fallback={<LearnNote text="Loading…" />}>
                    <LearnPanel shown={shown()} />
                  </Loading>
                </Errored>
              )}
            </Show>
          </div>
          <StatusBar />
        </main>
        <OpenDialog open={opening()} onClose={() => setOpening(false)} />
        <ShortcutsDialog open={shortcuts()} onClose={() => setShortcuts(false)} />
        <Show when={app.walking()}>
          <Walkthrough
            onClose={() => {
              app.walk(false);
              remember(WALKED, 'done');
            }}
          />
        </Show>
        <ContextMenu />
        <DropZone />
      </div>
    </AppContext>
  );
}
