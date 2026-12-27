import { createSignal, For, Match, Show, Switch } from 'solid-js';
import { NARROWEST, WIDEST } from '../commands/settings';
import { toHex } from '../engine/color';
import type { Clipping, Rgb, ViewState } from '../engine';
import { useApp } from '../state/app';
import { DrawingOptions } from './DrawingOptions';
import { Legend } from './Legend';
import { MOUSE } from './mouse';
import { Button } from './primitives/Button';
import { SegmentedControl } from './primitives/SegmentedControl';
import { Tabs } from './primitives/Tabs';
import { Toggle } from './primitives/Toggle';
import { target } from './shortcuts';
import { VIEWPORT_BACKGROUND } from './theme/molecule-colors';

const TABS = [
  { value: 'view', label: 'View' },
  { value: 'drawing', label: 'Drawing' },
  { value: 'mouse', label: 'Mouse' },
] as const;

/** How to look at the scene. It stays open, so that the effect can be seen. */
export function ViewPanel(props: { onClose: () => void; onShowShortcuts: () => void }) {
  const app = useApp();
  const [tab, setTab] = createSignal<(typeof TABS)[number]['value']>('view');
  return (
    <Show when={app.view()}>
      {(view) => (
        <section class="options view-panel" aria-label="View options">
          <Tabs
            label="View options"
            tabs={TABS}
            value={tab()}
            onChange={setTab}
            close={{ label: 'Close view options', onClose: () => props.onClose() }}
          >
            <Switch>
              <Match when={tab() === 'view'}>
                <SceneOptions view={view()} />
              </Match>
              <Match when={tab() === 'drawing'}>
                <DrawingOptions />
              </Match>
              <Match when={tab() === 'mouse'}>
                <MouseOptions view={view()} onShowShortcuts={props.onShowShortcuts} />
              </Match>
            </Switch>
          </Tabs>
        </section>
      )}
    </Show>
  );
}

function SceneOptions(props: { view: ViewState }) {
  const app = useApp();
  const set = (name: string, value: string) => void app.do({ name: 'set', args: { name, value } });
  const crystals = () => app.objects().filter((o) => o.enabled && o.unitCell !== null);
  return (
    <div class="view-groups">
      <section aria-label="Camera">
        <h3>{target(app).selection ? 'Look at the selection' : 'Look at everything'}</h3>
        <div class="button-row">
          <Button onClick={() => void app.do({ name: 'zoom', args: target(app) })}>Zoom</Button>
          <Button onClick={() => void app.do({ name: 'center', args: target(app) })}>Centre</Button>
          <Button onClick={() => void app.do({ name: 'orient', args: target(app) })}>Orient</Button>
        </div>
        <SegmentedControl
          label="Projection"
          options={[
            { value: 'perspective', label: 'Perspective' },
            { value: 'orthographic', label: 'Orthographic' },
          ]}
          value={props.view.projection}
          onChange={(projection) =>
            set('orthoscopic', projection === 'orthographic' ? 'on' : 'off')
          }
        />
        <label class="slider">
          <span>Field of view</span>
          <input
            type="range"
            min={NARROWEST}
            max={WIDEST}
            value={props.view.fieldOfView}
            onInput={(event) => {
              const fieldOfView = event.currentTarget.valueAsNumber;
              app.navigate((engine) => engine.configure({ fieldOfView }));
            }}
            onChange={(event) => set('field_of_view', event.currentTarget.value)}
          />
          <span class="options-value">{Math.round(props.view.fieldOfView)}°</span>
        </label>
      </section>

      <section aria-label="Depth">
        <h3>Cut the scene open</h3>
        <PlaneSlider plane="near" label="Near plane" clipping={props.view.clipping} />
        <PlaneSlider plane="far" label="Far plane" clipping={props.view.clipping} />
        <Toggle
          label="Fade what is far away"
          on={props.view.fog}
          onChange={(on) => set('depth_cue', on ? 'on' : 'off')}
        />
      </section>

      <section aria-label="Scenery">
        <h3>Background</h3>
        <Backgrounds color={props.view.background} />
        <Toggle
          label="Colour legend"
          on={props.view.legend}
          onChange={(on) => set('legend', on ? 'on' : 'off')}
        />
        <Toggle
          label="Axes"
          on={props.view.axes}
          onChange={(on) => set('axes', on ? 'on' : 'off')}
        />
        <Toggle
          label="Unit cell"
          on={crystals().some((object) => object.unitCell)}
          disabled={crystals().length === 0}
          onChange={(on) => {
            const selection = crystals()
              .map(({ name }) => name)
              .join(' or ');
            void app.do({
              name: on ? 'show' : 'hide',
              args: { representation: 'cell', selection },
            });
          }}
        />
      </section>

      <section aria-label="Motion">
        <h3>Motion</h3>
        <SegmentedControl
          label="Motion"
          options={[
            { value: 'still', label: 'Still' },
            { value: 'rock', label: 'Rock' },
            { value: 'spin', label: 'Spin' },
          ]}
          value={props.view.motion}
          onChange={(motion) => {
            if (motion !== 'still') return void app.do({ name: motion, args: { switch: 'on' } });
            const { motion: now } = props.view;
            if (now !== 'still') void app.do({ name: now, args: { switch: 'off' } });
          }}
        />
      </section>
    </div>
  );
}

function MouseOptions(props: { view: ViewState; onShowShortcuts: () => void }) {
  const app = useApp();
  return (
    <div class="view-groups">
      <section aria-label="Mouse">
        <SegmentedControl
          label="Mouse"
          options={[
            { value: 'simple', label: 'Simple' },
            { value: 'pymol', label: 'PyMOL' },
          ]}
          value={props.view.mouseMode}
          onChange={(value) => void app.do({ name: 'set', args: { name: 'mouse_mode', value } })}
        />
        <Legend rows={MOUSE[props.view.mouseMode]} />
        <Button onClick={() => props.onShowShortcuts()}>Keyboard shortcuts</Button>
      </section>
    </div>
  );
}

const signOf = (plane: 'near' | 'far') => (plane === 'near' ? -1 : 1);

/** Both run from the viewer on the left to the far end of the scene on the right. */
function PlaneSlider(props: { plane: 'near' | 'far'; label: string; clipping: Clipping }) {
  const app = useApp();
  let before: number | null = null;
  const place = () => {
    const { depth } = props.clipping;
    const at = (signOf(props.plane) * props.clipping[props.plane]) / Math.max(depth, 1);
    return Math.max(0, Math.min(100, 50 * (1 + at)));
  };
  return (
    <label class="slider">
      <span>{props.label}</span>
      <input
        type="range"
        min="0"
        max="100"
        step="0.5"
        value={place()}
        onInput={(event) => {
          const { plane } = props;
          const sign = signOf(plane);
          const at = event.currentTarget.valueAsNumber / 50 - 1;
          app.navigate((engine) => {
            const { clipping } = engine.view();
            before ??= clipping[plane];
            engine.setClipping({ [plane]: sign * at * clipping.depth });
          });
        }}
        onChange={() => {
          const { plane } = props;
          // The command starts from where the plane was, so that replaying it does the same.
          app.navigate((engine) => {
            const now = engine.view().clipping[plane];
            const towards = -signOf(plane) * (now - (before ?? now));
            if (before !== null) engine.setClipping({ [plane]: before });
            before = null;
            const distance = towards.toFixed(1);
            void app.do({ name: 'clip', args: { mode: plane, distance } });
          });
        }}
      />
    </label>
  );
}

const BACKGROUNDS: readonly { label: string; color: Rgb; name?: string }[] = [
  { label: 'Panel colour', color: VIEWPORT_BACKGROUND },
  { label: 'Black', color: 0x000000, name: 'black' },
  { label: 'Grey', color: 0x808080, name: 'grey' },
  { label: 'White', color: 0xffffff, name: 'white' },
];

function Backgrounds(props: { color: Rgb }) {
  const app = useApp();
  const paint = (color: string | undefined) =>
    void app.do({ name: 'bg_color', args: color ? { color } : {} });
  return (
    <div class="swatches" role="group" aria-label="Background">
      <For each={BACKGROUNDS}>
        {({ label, color, name }) => (
          <button
            type="button"
            class="swatch"
            style={{ background: toHex(color) }}
            aria-label={label}
            aria-pressed={props.color === color ? 'true' : 'false'}
            title={label}
            onClick={() => paint(name)}
          />
        )}
      </For>
      <label class="swatch-custom">
        Custom
        <input
          type="color"
          value={toHex(props.color)}
          onInput={(event) => {
            const background = parseInt(event.currentTarget.value.slice(1), 16);
            app.navigate((engine) => engine.configure({ background }));
          }}
          onChange={(event) => paint(event.currentTarget.value)}
        />
      </label>
    </div>
  );
}
