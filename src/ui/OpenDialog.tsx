import { createSignal, Show } from 'solid-js';
import { EntrySearch, RecentEntries } from './EntrySearch';
import { FileButton } from './FileButton';
import { Dialog } from './primitives/Dialog';

export function OpenDialog(props: { open: boolean; onClose: () => void }) {
  const [searching, setSearching] = createSignal(false);
  return (
    <Dialog title="Open structure" wide open={props.open} onClose={() => props.onClose()}>
      {/* Made anew each time, so that it opens empty. */}
      <Show when={props.open}>
        <EntrySearch onOpen={() => props.onClose()} onSearching={setSearching} />
        <Show when={!searching()}>
          <RecentEntries onOpen={() => props.onClose()} />
        </Show>
        <div class="dialog-actions">
          <FileButton onOpen={() => props.onClose()} />
        </div>
      </Show>
    </Dialog>
  );
}
