import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js';
import type { LogEntry } from '../commands/bus';
import { commandNames, COMMANDS, usage } from '../commands/registry';
import { useApp } from '../state/app';
import { IconButton } from './primitives/Button';
import { Tabs } from './primitives/Tabs';
import { Prompt } from './Prompt';
import { MeasurementTable } from './MeasurementTable';
import { ScriptPanel } from './ScriptPanel';

const TABS = [
  { value: 'log', label: 'Log' },
  { value: 'values', label: 'Measurements' },
  { value: 'script', label: 'Script' },
  { value: 'commands', label: 'Commands' },
] as const;

export function Console(props: { onClose: () => void }) {
  const app = useApp();
  const [tab, setTab] = createSignal<(typeof TABS)[number]['value']>('log');
  const [text, setText] = createSignal('');
  let log: HTMLOListElement | undefined;
  let prompt!: HTMLTextAreaElement;

  createEffect(
    () => [app.log().at(-1)?.id, tab()],
    () => {
      if (log) log.scrollTop = log.scrollHeight;
    },
  );
  // A script that was opened is there to be read before it runs.
  createEffect(
    () => app.script().opened,
    (opened) => {
      if (opened > 0) setTab('script');
    },
  );

  const edit = (command: string) => {
    setText(command);
    prompt.focus();
  };
  const run = (command: string) => {
    setTab('log');
    void app.run(command);
  };

  return (
    <section class="console" aria-label="Command line">
      <Tabs
        label="Command line panels"
        tabs={TABS}
        value={tab()}
        onChange={setTab}
        close={{ label: 'Close command line', onClose: () => props.onClose() }}
      >
        <Switch>
          <Match when={tab() === 'log'}>
            <ol class="log" ref={(element) => (log = element)}>
              <For each={app.log()}>
                {(entry) => (
                  <Show
                    when={entry.kind === 'command'}
                    fallback={<li class={`log-${entry.kind}`}>{entry.text}</li>}
                  >
                    <CommandLine entry={entry} onEdit={edit} onRun={run} />
                  </Show>
                )}
              </For>
            </ol>
          </Match>
          <Match when={tab() === 'values'}>
            <MeasurementTable />
          </Match>
          <Match when={tab() === 'script'}>
            <ScriptPanel onRun={() => setTab('log')} />
          </Match>
          <Match when={tab() === 'commands'}>
            <dl class="command-list">
              <For each={commandNames()}>
                {(name) => (
                  <div>
                    <dt>{usage(name)}</dt>
                    <dd>{COMMANDS[name].summary}</dd>
                    <dd>
                      <button type="button" onClick={() => edit(COMMANDS[name].example)}>
                        {COMMANDS[name].example}
                      </button>
                    </dd>
                  </div>
                )}
              </For>
            </dl>
          </Match>
        </Switch>
      </Tabs>
      {/* The log itself has buttons in it, which nobody wants to hear about each time. */}
      <p class="sr-only" aria-live="polite">
        {app.log().at(-1)?.text}
      </p>
      <Prompt
        ref={(field) => (prompt = field)}
        text={text()}
        onText={setText}
        onSubmit={(command) => {
          setText('');
          run(command);
        }}
      />
    </section>
  );
}

/** Something that was done, to look at, copy or do again. */
function CommandLine(props: {
  entry: LogEntry;
  onEdit: (command: string) => void;
  onRun: (command: string) => void;
}) {
  const app = useApp();
  const [copied, setCopied] = createSignal(false);
  // Only the latest is on the way of the Tab key. The arrow keys in the prompt reach the others.
  const latest = () => app.log().findLast(({ kind }) => kind === 'command')?.id === props.entry.id;
  const copy = async () => {
    await navigator.clipboard.writeText(props.entry.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <li class="log-command">
      <button
        type="button"
        class="log-text"
        title="Edit this command"
        tabindex={latest() ? 0 : -1}
        onClick={() => props.onEdit(props.entry.text)}
      >
        {props.entry.text}
      </button>
      <span class="log-actions">
        <IconButton
          icon={copied() ? 'check' : 'copy'}
          label={copied() ? 'Copied' : 'Copy'}
          tabindex={latest() ? 0 : -1}
          onClick={() => void copy()}
        />
        <IconButton
          icon="play"
          label="Run again"
          tabindex={latest() ? 0 : -1}
          onClick={() => props.onRun(props.entry.text)}
        />
      </span>
    </li>
  );
}
