import { For } from 'solid-js';
import { LABELS } from '../commands/labels';
import type { Command } from '../commands/types';
import { useApp } from '../state/app';

/** What to write next to `selection`. The labels of all of `clear` can go again. */
export function LabelChoices(props: {
  selection: string;
  clear: string | undefined;
  /** Closes the menu too. */
  run: (command: Command) => void;
  close: () => void;
}) {
  const app = useApp();
  const label = (expression: string) =>
    props.run({ name: 'label', args: { selection: props.selection, expression } });
  return (
    <>
      <div class="menu-grid menu-grid-wide">
        <For each={Object.values(LABELS)}>
          {({ label: text, expression }) => (
            <button type="button" role="menuitem" tabindex={-1} onClick={() => label(expression)}>
              {text}
            </button>
          )}
        </For>
        <button
          type="button"
          role="menuitem"
          tabindex={-1}
          onClick={() =>
            props.run({ name: 'label', args: props.clear ? { selection: props.clear } : {} })
          }
        >
          Clear
        </button>
      </div>
      <form
        class="label-format"
        onSubmit={(event) => {
          event.preventDefault();
          const text = new FormData(event.currentTarget).get('expression');
          if (typeof text === 'string' && text.trim()) label(text.trim());
        }}
      >
        <input
          type="text"
          name="expression"
          role="menuitem"
          tabindex={-1}
          aria-label="Your own label"
          title="Properties such as resn, resi, name, chain, b and q, and “text” in quotes, with + between them"
          placeholder={'Your own: chain+"/"+resi'}
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
        />
      </form>
      <div class="menu-grid menu-grid-wide">
        <button
          type="button"
          role="menuitem"
          tabindex={-1}
          onClick={() => {
            props.close();
            app.setMode({ kind: 'labels' });
          }}
        >
          Move by dragging
        </button>
      </div>
    </>
  );
}
