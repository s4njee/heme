import { createEffect, createSignal, createUniqueId, For, Show, untrack } from 'solid-js';
import { commonStart, complete, type Completion } from '../commands/complete';
import { useApp } from '../state/app';
import { Typed } from '../state/typed';

/** More rows than this scroll. */
const MOST_ROWS = 6;

/**
 * Where commands are typed. Enter runs them and Shift+Enter starts another line, so that a whole
 * script can be pasted.
 */
export function Prompt(props: {
  text: string;
  onText: (text: string) => void;
  onSubmit: (text: string) => void;
  ref: (field: HTMLTextAreaElement) => void;
}) {
  const app = useApp();
  const typed = new Typed();
  const list = createUniqueId();
  const [found, setFound] = createSignal<Completion | null>(null);
  /** The option that is filled in, or -1 while only what they have in common is. */
  const [chosen, setChosen] = createSignal(-1);
  let field!: HTMLTextAreaElement;
  let options: HTMLUListElement | undefined;

  const close = () => {
    setFound(null);
    setChosen(-1);
  };
  const write = (text: string) => {
    props.onText(text);
    // The field has its new text before the next key.
    field.value = text;
    field.setSelectionRange(text.length, text.length);
  };
  const submit = () => {
    const text = props.text.trim();
    if (!text) return;
    close();
    typed.add(text);
    props.onSubmit(text);
  };

  /** Fill in what is certain, and after that one option after the other. */
  const next = (by: 1 | -1): boolean => {
    const { value } = field;
    const open = found();
    if (open) {
      const count = open.options.length;
      const from = chosen() < 0 && by < 0 ? 0 : chosen();
      const at = (from + by + count) % count;
      setChosen(at);
      write(value.slice(0, open.start) + open.options[at]!);
      return true;
    }
    const offer = complete(value, app.vocabulary());
    if (!offer) return false;
    const start = value.slice(0, offer.start);
    if (offer.options.length === 1) {
      write(start + offer.options[0]!);
      return true;
    }
    const common = commonStart(offer.options);
    if (common.length > value.length - offer.start) write(start + common);
    setFound(offer);
    setChosen(-1);
    return true;
  };

  const press = (event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    // The key ends a word that is being composed, as in Japanese.
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const { value, selectionStart, selectionEnd } = event.currentTarget;
    const atEnd = selectionStart === value.length && selectionEnd === value.length;
    switch (event.key) {
      case 'Enter':
        if (event.shiftKey) return;
        event.preventDefault();
        return submit();
      case 'Tab':
        // With nothing to complete, Tab goes to the next control as everywhere else.
        if (!value.trim() || !atEnd || (event.shiftKey && !found())) return;
        if (next(event.shiftKey ? -1 : 1)) event.preventDefault();
        return;
      case 'Escape':
        if (!found()) return;
        event.preventDefault();
        return close();
      case 'ArrowUp':
      case 'ArrowDown': {
        const up = event.key === 'ArrowUp';
        // In several lines the arrows go from line to line first.
        const beyond = up ? value.slice(0, selectionStart) : value.slice(selectionEnd);
        if (event.shiftKey || beyond.includes('\n')) return;
        event.preventDefault();
        close();
        const line = typed.step(up ? -1 : 1, value);
        if (line !== null) write(line);
        return;
      }
    }
  };

  const rows = () => Math.min(MOST_ROWS, props.text.split('\n').length);
  createEffect(chosen, () => {
    options?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  });

  return (
    <div class="prompt">
      <Show when={found()}>
        {(offer) => (
          <ul
            class="completions"
            id={list}
            role="listbox"
            aria-label="Completions"
            ref={(element) => (options = element)}
          >
            <For each={offer().options}>
              {(option, i) => (
                <li
                  id={`${list}-${i()}`}
                  role="option"
                  aria-selected={chosen() === i() ? 'true' : 'false'}
                  onPointerDown={(event) => {
                    // The field keeps the focus.
                    event.preventDefault();
                    write(field.value.slice(0, untrack(offer).start) + option);
                    close();
                  }}
                >
                  {option}
                </li>
              )}
            </For>
          </ul>
        )}
      </Show>
      <label for="prompt">Heme&gt;</label>
      <textarea
        ref={(element) => {
          field = element;
          props.ref(element);
        }}
        id="prompt"
        rows={rows()}
        placeholder="Type a command, such as: color marine, chain A"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-controls={found() ? list : undefined}
        aria-activedescendant={found() && chosen() >= 0 ? `${list}-${chosen()}` : undefined}
        value={props.text}
        onInput={(event) => {
          close();
          props.onText(event.currentTarget.value);
        }}
        onKeyDown={press}
        onBlur={close}
      />
    </div>
  );
}
