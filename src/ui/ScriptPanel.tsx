import { createSignal, Show } from 'solid-js';
import { useApp } from '../state/app';
import { Button } from './primitives/Button';
import { Toggle } from './primitives/Toggle';

/** A script of commands: opened from a file, pasted or typed. */
export function ScriptPanel(props: { onRun: () => void }) {
  const app = useApp();
  const [keepGoing, setKeepGoing] = createSignal(false);
  let input!: HTMLInputElement;
  const run = () => {
    props.onRun();
    void app.runScript(app.script().text, { keepGoing: keepGoing() });
  };
  return (
    <div class="script">
      <div class="script-field">
        <textarea
          class="script-text"
          aria-label="Script"
          placeholder={'Paste a PyMOL script here, or open a .pml file:\n\nfetch 4hhb\nas cartoon'}
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          value={app.script().text}
          onInput={(event) => app.setScript({ ...app.script(), text: event.currentTarget.value })}
        />
        <Show when={app.script().name}>
          <span class="script-name">{app.script().name}</span>
        </Show>
      </div>
      <div class="script-actions">
        <Button primary disabled={!app.script().text.trim()} onClick={run}>
          Run
        </Button>
        <Button onClick={() => input.click()}>Open…</Button>
        <Button
          disabled={app.steps().undo === null}
          onClick={() => void app.do({ name: 'save', args: { filename: 'heme.pml' } })}
        >
          Save commands so far
        </Button>
        <Toggle label="Go on after mistakes" on={keepGoing()} onChange={setKeepGoing} />
        <input
          ref={input}
          type="file"
          hidden
          accept=".pml,.txt"
          aria-label="Script file"
          onChange={(event) => {
            const [file] = event.currentTarget.files ?? [];
            event.currentTarget.value = '';
            if (file) void app.openScript(file);
          }}
        />
      </div>
    </div>
  );
}
