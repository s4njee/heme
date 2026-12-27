import { createSignal, onSettled, Show } from 'solid-js';
import { useApp } from '../state/app';

/** Opens files that are dropped anywhere on the window. */
export function DropZone() {
  const app = useApp();
  const [over, setOver] = createSignal(false);

  onSettled(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const drag = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Without this the browser would leave the page and show the file.
      event.preventDefault();
      setOver(true);
    };
    const leave = (event: DragEvent) => {
      // Moving between elements also “leaves”; only the edge of the window has nothing beyond it.
      if (!event.relatedTarget) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setOver(false);
      void app.openFiles([...event.dataTransfer!.files]);
    };
    const listening = new AbortController();
    const { signal } = listening;
    window.addEventListener('dragenter', drag, { signal });
    window.addEventListener('dragover', drag, { signal });
    window.addEventListener('dragleave', leave, { signal });
    window.addEventListener('drop', drop, { signal });
    return () => listening.abort();
  });

  return (
    <Show when={over()}>
      <div class="drop">
        <p>Drop to open. The file stays on your computer.</p>
      </div>
    </Show>
  );
}
