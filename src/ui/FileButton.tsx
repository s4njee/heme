import { FILE_TYPES } from '../data/files';
import { useApp } from '../state/app';
import { Button } from './primitives/Button';

/** Opens the browser's file picker. The input itself can't be styled, so a button stands in. */
export function FileButton(props: { onOpen?: () => void }) {
  const app = useApp();
  let input!: HTMLInputElement;
  return (
    <>
      <Button onClick={() => input.click()}>Open a file…</Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={FILE_TYPES.join(',')}
        aria-label="Structure files"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // So that choosing the same file again counts as a change.
          event.currentTarget.value = '';
          props.onOpen?.();
          void app.openFiles(files);
        }}
      />
    </>
  );
}
