/** Arrow keys, Home and End move focus among the matching elements inside the event's target. */
export function moveFocus(
  event: KeyboardEvent & { currentTarget: HTMLElement },
  selector: string,
  axis: 'horizontal' | 'vertical',
): void {
  // In a text field most of them move the cursor.
  const typing = event.target instanceof HTMLInputElement && event.target.type === 'text';
  if (typing && !event.key.startsWith('ArrowUp') && !event.key.startsWith('ArrowDown')) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const current = items.indexOf(document.activeElement as HTMLElement);
  const [back, forward] =
    axis === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  let next: number;
  if (event.key === forward) next = (current + 1) % items.length;
  else if (event.key === back) next = (current - 1 + items.length) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else return;
  event.preventDefault();
  items[next]?.focus();
}
