import { Match, Show, Switch } from 'solid-js';
import { joinTitles } from '../analysis/names';
import { useApp } from '../state/app';
import { hintFor, type Measuring } from '../state/measuring';
import { Button } from './primitives/Button';
import { SegmentedControl } from './primitives/SegmentedControl';

/** Says what the pointer does while it doesn't select, and how to end that. */
export function ModeBar() {
  const app = useApp();
  const measuring = () => {
    const mode = app.mode();
    return mode?.kind === 'measure' ? mode.measuring : null;
  };
  return (
    <Show when={app.mode()} fallback={<CloseUpBar />}>
      <section class="mode-bar" aria-label={measuring() ? 'Measure' : 'Move labels'}>
        <Switch>
          <Match when={measuring()}>{(now) => <MeasureOptions now={now()} />}</Match>
          <Match when={app.mode()?.kind === 'labels'}>
            <p>Drag labels to where they can be read. Anywhere else, dragging turns the scene.</p>
          </Match>
        </Switch>
        <Button onClick={() => app.setMode(null)}>Done</Button>
      </section>
    </Show>
  );
}

/** What is looked at up close, and how to go back. */
function CloseUpBar() {
  const app = useApp();
  return (
    // The panel has the same button, and more to say.
    <Show when={app.analysis() !== 'closeup' && app.focused()}>
      {(focus) => (
        <section class="mode-bar" aria-label="Close-up">
          <p>{joinTitles(focus().titles)}</p>
          <Button onClick={() => void app.do({ name: 'unfocus', args: {} })}>Done</Button>
        </section>
      )}
    </Show>
  );
}

function MeasureOptions(props: { now: Measuring }) {
  const app = useApp();
  const change = (measuring: Partial<Measuring>) => app.measure(measuring);
  return (
    <>
      <div class="mode-choices">
        <SegmentedControl
          label="What to measure"
          options={[
            { value: 'distance', label: 'Distance' },
            { value: 'angle', label: 'Angle' },
            { value: 'dihedral', label: 'Dihedral' },
          ]}
          value={props.now.kind}
          onChange={(kind) => change({ kind })}
        />
        <SegmentedControl
          label="Between"
          options={[
            { value: 'atoms', label: 'Atoms' },
            { value: 'rings', label: 'Ring centres' },
            { value: 'residues', label: 'Residue centres' },
          ]}
          value={props.now.from}
          onChange={(from) => change({ from })}
        />
      </div>
      <p role="status">{hintFor(props.now)}</p>
    </>
  );
}
