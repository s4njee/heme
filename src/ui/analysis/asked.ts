import { type Accessor, createEffect, createSignal } from 'solid-js';
import { CommandError } from '../../commands/types';
import { EngineError, type Engine } from '../../engine';
import type { App } from '../../state/app';

export type Asked<T> =
  | { readonly value: T; readonly problem: null }
  | { readonly value: null; readonly problem: string };

/** What the engine says now, or why it can't. Asks again when the scene changes. */
export function ask<T>(app: App, question: (engine: Engine) => T): Asked<T> {
  app.objects();
  app.selections();
  try {
    const value = app.ask(question);
    return value === undefined ? { value: null, problem: '' } : { value, problem: null };
  } catch (error) {
    return { value: null, problem: problemOf(error) };
  }
}

/** The same for what takes the engine a while. Both are null until it is there. */
export function createAnswer<T>(
  app: App,
  about: () => string,
  question: (engine: Engine, about: string) => Promise<T>,
  /** `selections` asks again when something is selected, which a click does. */
  options: { readonly selections?: boolean } = {},
): Accessor<Asked<T> | { readonly value: null; readonly problem: null }> {
  const [found, setFound] = createSignal<
    Asked<T> | { readonly value: null; readonly problem: null }
  >({ value: null, problem: null });
  let latest = 0;
  createEffect(
    () => [about(), app.objects(), options.selections ? app.selections() : null] as const,
    ([what]) => {
      const turn = ++latest;
      const settle = (next: Asked<T>) => {
        if (turn === latest) setFound(() => next);
      };
      // An expression that matches nothing is refused at once, and not with the promise.
      Promise.resolve()
        .then(() => app.ask((engine) => question(engine, what)))
        .then(
          (value) =>
            settle(value === undefined ? { value: null, problem: '' } : { value, problem: null }),
          (error: unknown) => settle({ value: null, problem: problemOf(error) }),
        );
    },
  );
  return found;
}

export function problemOf(error: unknown): string {
  if (error instanceof EngineError || error instanceof CommandError) return error.message;
  console.error(error);
  return 'That didn’t work.';
}
