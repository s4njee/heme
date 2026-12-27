import type { JSX } from '@solidjs/web';
import { createEffect, createUniqueId } from 'solid-js';
import { IconButton } from './Button';

/** A modal dialog. The browser's own element traps focus, closes on Escape and restores focus. */
export function Dialog(props: {
  title: string;
  open: boolean;
  onClose: () => void;
  wide?: boolean;
  children: JSX.Element;
}) {
  const titleId = createUniqueId();
  let dialog!: HTMLDialogElement;

  createEffect(
    () => props.open,
    (open) => {
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    },
  );

  return (
    <dialog
      ref={dialog}
      class={['dialog', { 'dialog-wide': !!props.wide }]}
      aria-labelledby={titleId}
      onClose={() => props.onClose()}
      onClick={(event) => {
        // The backdrop belongs to the dialog element; its content sits in a child.
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class="dialog-body">
        <header>
          <h2 id={titleId}>{props.title}</h2>
          <IconButton icon="close" label="Close" onClick={() => props.onClose()} />
        </header>
        {props.children}
      </div>
    </dialog>
  );
}
