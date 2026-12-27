import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { term } from '../../learn/glossary';
import { useApp } from '../../state/app';

/** How far the note stays from the word, and from the edges of the window. */
const GAP = 6;

/** Above the word if there is room, and otherwise below it. */
function place(word: HTMLElement, note: HTMLElement) {
  const at = word.getBoundingClientRect();
  const { width, height } = note.getBoundingClientRect();
  const left = Math.max(GAP, Math.min(at.left, window.innerWidth - width - GAP));
  const above = at.top - height - GAP;
  note.style.left = `${left}px`;
  note.style.top = `${above >= GAP ? above : at.bottom + GAP}px`;
}

/**
 * A technical word with its meaning on hover, and the longer explanation a click away (E13-S8).
 * Anything in Heme that says “B-factor” or “asymmetric unit” should say it through this.
 */
export function Term(props: { name: string; children?: JSX.Element }) {
  const app = useApp();
  const id = createUniqueId();
  const found = () => term(props.name);
  let word: HTMLButtonElement | undefined;
  let note: HTMLSpanElement | undefined;
  // A popover is drawn over everything, so the edge of a panel can't cut it off.
  const open = () => {
    if (!word || !note || note.matches(':popover-open')) return;
    note.showPopover();
    place(word, note);
  };
  const close = () => {
    if (note?.matches(':popover-open')) note.hidePopover();
  };
  return (
    <Show when={found()} fallback={props.children}>
      {(one) => (
        <span class="term-holder">
          <button
            ref={(element) => (word = element)}
            type="button"
            class="term"
            aria-describedby={id}
            onPointerEnter={open}
            onPointerLeave={close}
            onFocus={open}
            onBlur={close}
            onClick={() => {
              close();
              app.learn('glossary', one().name);
            }}
          >
            {props.children ?? one().title}
          </button>
          <span
            ref={(element) => (note = element)}
            class="term-note"
            role="tooltip"
            id={id}
            popover="manual"
          >
            <strong>{one().title}</strong>
            <span>{one().short}</span>
            <em>Click for more</em>
          </span>
        </span>
      )}
    </Show>
  );
}
