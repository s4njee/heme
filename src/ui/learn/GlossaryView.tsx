import { createMemo, createSignal, For, Show } from 'solid-js';
import { glossary, type Term as GlossaryTerm } from '../../learn/glossary';
import { TextField } from '../primitives/TextField';
import { Term } from './Term';

/** Every term Heme explains, with the long version of each (E13-S8). */
export function GlossaryView(props: { item: string }) {
  const [text, setText] = createSignal('');
  const [opened, setOpened] = createSignal<string | null>(null);
  const open = () => opened() ?? props.item;
  const shown = createMemo(() => {
    const wanted = text().trim().toLowerCase();
    if (!wanted) return glossary();
    return glossary().filter(
      (one) =>
        one.title.toLowerCase().includes(wanted) ||
        one.name.includes(wanted) ||
        one.short.toLowerCase().includes(wanted),
    );
  });
  return (
    <section class="learn-part" aria-label="Glossary">
      <h3>Glossary</h3>
      <TextField label="Find a term" placeholder="Find a term" value={text()} onInput={setText} />
      <dl class="learn-glossary">
        <For each={shown()}>
          {(one) => (
            <Entry
              term={one}
              open={open() === one.name}
              onToggle={() => setOpened(open() === one.name ? '' : one.name)}
            />
          )}
        </For>
      </dl>
      <Show when={shown().length === 0}>
        <p>{`Nothing here matches “${text()}”.`}</p>
      </Show>
    </section>
  );
}

function Entry(props: { term: GlossaryTerm; open: boolean; onToggle: () => void }) {
  return (
    <div class={['learn-term', { 'learn-term-open': props.open }]}>
      <dt>
        <button
          type="button"
          aria-expanded={props.open ? 'true' : 'false'}
          onClick={() => props.onToggle()}
        >
          {props.term.title}
        </button>
      </dt>
      <dd>
        <p>{props.term.short}</p>
        <Show when={props.open}>
          <>
            <For each={props.term.long}>{(paragraph) => <p>{paragraph}</p>}</For>
            <Show when={props.term.see && props.term.see.length > 0}>
              <p class="learn-see">
                See also:{' '}
                <For each={props.term.see}>
                  {(name, index) => (
                    <>
                      <Show when={index() > 0}>{', '}</Show>
                      <Term name={name} />
                    </>
                  )}
                </For>
              </p>
            </Show>
          </>
        </Show>
      </dd>
    </div>
  );
}
