import { For, Show } from 'solid-js';
import type { ObjectSummary } from '../engine';
import { useApp } from '../state/app';
import { IconButton } from './primitives/Button';

const RATES = [1, 2, 5, 10, 20, 30];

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
