import { useApp } from '../../state/app';
import { IconButton } from '../primitives/Button';

/** Stands in for the Learn panel while it loads, or if it can’t. */
export function LearnNote(props: { readonly text: string; readonly alert?: boolean }) {
  const app = useApp();
  return (
    <aside class="analysis learn" aria-label="Learn">
      <header class="analysis-bar">
        <span>Learn</span>
        <IconButton icon="close" label="Close Learn" onClick={() => app.learn(null)} />
      </header>
      <div class="analysis-body">
        <p role={props.alert ? 'alert' : 'status'}>{props.text}</p>
      </div>
    </aside>
  );
}
