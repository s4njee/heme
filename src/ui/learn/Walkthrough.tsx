import { createSignal, Show } from 'solid-js';
import { WALKTHROUGH } from '../../learn/onboarding';
import { useApp } from '../../state/app';
import { Button, IconButton } from '../primitives/Button';

/** A card over the viewport that explains the interface in six steps (E13-S14). */
export function Walkthrough(props: { onClose: () => void }) {
  const app = useApp();
  const [at, setAt] = createSignal(0);
  const step = () => WALKTHROUGH[at()]!;
  const last = () => at() === WALKTHROUGH.length - 1;
  return (
    <aside class="walkthrough" role="dialog" aria-label="Getting started">
      <header>
        <h2>{step().title}</h2>
        <IconButton icon="close" label="Close the walkthrough" onClick={props.onClose} />
      </header>
      <p>{step().text}</p>
      <Show when={step().command}>
        {(command) => (
          <p>
            <button type="button" class="link" onClick={() => void app.run(command())}>
              {`Try it: ${command()}`}
            </button>
          </p>
        )}
      </Show>
      <footer>
        <span class="walkthrough-count">{`${at() + 1} of ${WALKTHROUGH.length}`}</span>
        <div class="learn-actions">
          <Show when={at() > 0}>
            <Button onClick={() => setAt((one) => one - 1)}>Back</Button>
          </Show>
          <Button primary onClick={() => (last() ? props.onClose() : setAt((one) => one + 1))}>
            {last() ? 'Done' : 'Next'}
          </Button>
        </div>
      </footer>
    </aside>
  );
}
