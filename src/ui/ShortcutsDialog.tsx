import { useApp } from '../state/app';
import { Legend } from './Legend';
import { KEYS, MOUSE, TOUCH } from './mouse';
import { Dialog } from './primitives/Dialog';

export function ShortcutsDialog(props: { open: boolean; onClose: () => void }) {
  const app = useApp();
  return (
    <Dialog title="Mouse and keyboard" open={props.open} onClose={() => props.onClose()} wide>
      <div class="shortcuts">
        <section>
          <h3>Keyboard</h3>
          <Legend rows={KEYS} />
        </section>
        <section>
          <h3>Mouse</h3>
          <Legend rows={MOUSE[app.view()?.mouseMode ?? 'simple']} />
          <h3>Touch</h3>
          <Legend rows={TOUCH} />
        </section>
      </div>
    </Dialog>
  );
}
