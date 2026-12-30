import { createSignal, For, onSettled, Show, untrack } from 'solid-js';
import type { ObjectSummary } from '../engine';
import { useApp } from '../state/app';
import { IconButton } from './primitives/Button';

const RATES = [1, 2, 5, 10, 20, 30];
/** How long a movement takes from one end to the other, in seconds. */
const PACES = [1, 2, 4, 8, 16];

/** For objects with several models: which one to show, playing them, or all at once. */
export function StateControls(props: { object: ObjectSummary }) {
  const app = useApp();
  const name = () => props.object.name;
  const playing = () => app.playing().includes(name());
  const rate = () => app.view()?.frameRate ?? 10;
  const set = (setting: string, value: string, selection?: string) =>
    void app.do({
      name: 'set',
      args: { name: setting, value, ...(selection === undefined ? {} : { selection }) },
    });
  const show = (state: number) => {
    const { states } = props.object;
    // From the last on to the first again, so that a click can keep going round.
    set('state', String(((state - 1 + states) % states) + 1), name());
  };
  return (
    <div class="states" role="group" aria-label={`States of ${name()}`}>
      <Show when={!props.object.allStates}>
        <div class="states-row">
          <input
            type="range"
            aria-label="State"
            min="1"
            max={props.object.states}
            value={props.object.state}
            onChange={(event) => show(event.currentTarget.valueAsNumber)}
          />
          <span class="options-value">
            {props.object.state} of {props.object.states}
          </span>
        </div>
      </Show>
      <div class="states-row">
        <Show when={!props.object.allStates}>
          <IconButton
            icon="chevronLeft"
            label="Previous state"
            tooltip="start"
            onClick={() => show(props.object.state - 1)}
          />
          <IconButton
            icon={playing() ? 'pause' : 'play'}
            label={playing() ? 'Stop playing' : 'Play the states'}
            tooltip="start"
            onClick={() =>
              void app.do({ name: playing() ? 'mstop' : 'mplay', args: { object: name() } })
            }
          />
          <IconButton
            icon="chevron"
            label="Next state"
            tooltip="start"
            onClick={() => show(props.object.state + 1)}
          />
          <select
            aria-label="States per second"
            title="States per second"
            onChange={(event) => set('movie_fps', event.currentTarget.value)}
          >
            <For each={[...new Set([...RATES, rate()])].sort((a, b) => a - b)}>
              {(one) => (
                <option value={one} selected={rate() === one}>
                  {one}/s
                </option>
              )}
            </For>
          </select>
        </Show>
        <button
          type="button"
          class="states-all"
          aria-pressed={props.object.allStates ? 'true' : 'false'}
          title="Draw every state at the same time"
          onClick={() => {
            if (playing()) void app.do({ name: 'mstop', args: { object: name() } });
            set('all_states', props.object.allStates ? 'off' : 'on', name());
          }}
        >
          {props.object.allStates ? `All ${props.object.states} at once` : 'All'}
        </button>
      </div>
    </div>
  );
}

/** For what goes from one shape to another: play, and a slider with everything in between. */
export function MovementControls(props: { object: ObjectSummary }) {
  const app = useApp();
  const name = () => props.object.name;
  const from = () => props.object.between?.[0] ?? '';
  const to = () => props.object.between?.[1] ?? '';
  const moving = () => props.object.moving || app.playing().includes(name());
  const [place, setPlace] = createSignal<number | null>(null);
  onSettled(() =>
    app.onGlide((one) => {
      if (one.name === untrack(name)) setPlace(one.place);
    }),
  );
  const pace = () => app.view()?.moveSeconds ?? 4;
  const set = (setting: string, value: string, selection?: string) =>
    void app.do({
      name: 'set',
      args: { name: setting, value, ...(selection === undefined ? {} : { selection }) },
    });
  const at = () => (moving() ? place() : null) ?? props.object.place ?? props.object.state;
  return (
    <div class="states" role="group" aria-label={`Movement of ${name()}`}>
      <div class="states-row">
        <input
          type="range"
          aria-label={`From ${from()} to ${to()}`}
          min="1"
          max={props.object.states}
          step="0.05"
          value={at()}
          onChange={(event) => set('state', event.currentTarget.value, name())}
        />
      </div>
      <div class="states-row movement-ends" aria-hidden="true">
        <span>{from()}</span>
        <span>{to()}</span>
      </div>
      <div class="states-row">
        <IconButton
          icon={moving() ? 'pause' : 'play'}
          label={moving() ? 'Stop moving' : 'Move there and back'}
          tooltip="start"
          onClick={() => {
            if (app.playing().includes(name())) {
              void app.do({ name: 'mstop', args: { object: name() } });
            } else if (app.canGlide(name())) set('moving', moving() ? 'off' : 'on', name());
            else void app.do({ name: 'mplay', args: { object: name() } });
          }}
        />
        <select
          aria-label="Seconds from one end to the other"
          title="Seconds from one end to the other"
          onChange={(event) => set('move_seconds', event.currentTarget.value)}
        >
          <For each={[...new Set([...PACES, pace()])].sort((a, b) => a - b)}>
            {(one) => (
              <option value={one} selected={pace() === one}>
                {one} s
              </option>
            )}
          </For>
        </select>
      </div>
    </div>
  );
}
