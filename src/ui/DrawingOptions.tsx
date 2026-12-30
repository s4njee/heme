import { For, Show } from 'solid-js';
import { DEFAULT_DRAWING, type Rgb, type SurfaceShape } from '../engine';
import { toHex } from '../engine/color';
import { LABEL_POINTS } from '../commands/settings';
import { useApp } from '../state/app';
import { Button } from './primitives/Button';
import { SegmentedControl } from './primitives/SegmentedControl';
import { Toggle } from './primitives/Toggle';
import { Term } from './learn/Term';

const SHAPES: Readonly<Record<SurfaceShape, string>> = {
  excluded: 'Where water can’t get: the usual molecular surface.',
  accessible: 'Where the middle of a water molecule can get. It lies 1.4 Å farther out.',
  gaussian: 'A smooth blob around the atoms. Quick to draw, and only roughly right.',
};

/** How representations look. Changes apply to every object. */
export function DrawingOptions() {
  const app = useApp();
  const objects = () => app.objects().filter((object) => object.enabled);
  /** Objects can differ after a command that names one. The panel shows the latest. */
  const drawing = () => objects().at(-1)?.drawing ?? DEFAULT_DRAWING;
  const hasHydrogens = () => objects().some(({ hydrogens }) => hydrogens);
  const set = (name: string, value: string) => void app.do({ name: 'set', args: { name, value } });
  const percent = (fraction: number) => `${Math.round(fraction * 100)}%`;
  return (
    <div class="view-groups">
      <section aria-label="Cartoon">
        <h3>Cartoon</h3>
        <SegmentedControl
          label="Cartoon style"
          options={[
            { value: 'automatic', label: 'Automatic' },
            { value: 'tube', label: 'Tube' },
            { value: 'putty', label: 'Putty' },
          ]}
          value={drawing().cartoonStyle}
          onChange={(type) => void app.do({ name: 'cartoon', args: { type } })}
        />
        <Show
          when={drawing().cartoonStyle === 'automatic'}
          fallback={
            <Show when={drawing().cartoonStyle === 'putty'}>
              <p>
                Thicker where the <Term name="b-factor">B-factor</Term> is higher, so where the
                atoms are less certain.
              </p>
            </Show>
          }
        >
          <SegmentedControl
            label="Helices"
            options={[
              { value: 'plain', label: 'Round' },
              { value: 'fancy', label: 'Flat' },
              { value: 'cylinders', label: 'Cylinders' },
            ]}
            value={drawing().helices}
            onChange={(helices) => {
              if (helices === 'cylinders') return set('cartoon_cylindrical_helices', 'on');
              set('cartoon_fancy_helices', helices === 'fancy' ? 'on' : 'off');
            }}
          />
          <SegmentedControl
            label="Bases of DNA and RNA"
            options={[
              { value: 'rings', label: 'Base rings' },
              { value: 'blocks', label: 'Base blocks' },
            ]}
            value={drawing().bases}
            onChange={(bases) => set('cartoon_bases', bases)}
          />
        </Show>
        <Slider
          label="See-through"
          of="cartoon"
          max={0.9}
          value={drawing().cartoonTransparency}
          text={percent}
          onChange={(value) => set('cartoon_transparency', value)}
        />
      </section>

      <section aria-label="Sticks and spheres">
        <h3>Sticks and spheres</h3>
        <Slider
          label="Stick radius"
          min={0.05}
          max={0.5}
          value={drawing().stickRadius}
          text={(radius) => `${radius.toFixed(2)} Å`}
          onChange={(value) => set('stick_radius', value)}
        />
        <Slider
          label="Sphere size"
          min={0.1}
          max={1.5}
          value={drawing().sphereScale}
          text={percent}
          onChange={(value) => set('sphere_scale', value)}
        />
        <Toggle
          label="Double and aromatic bonds"
          on={drawing().bondOrders}
          onChange={(on) => set('valence', on ? 'on' : 'off')}
        />
      </section>

      <section aria-label="Surface">
        <h3>Surface</h3>
        <SegmentedControl
          label="Surface shape"
          options={[
            { value: 'excluded', label: 'Excluded' },
            { value: 'accessible', label: 'Accessible' },
            { value: 'gaussian', label: 'Smooth' },
          ]}
          value={drawing().surfaceShape}
          onChange={(shape) => set('surface_shape', shape)}
        />
        <p>{SHAPES[drawing().surfaceShape]}</p>
        <Slider
          label="See-through"
          of="surface"
          max={0.9}
          value={drawing().surfaceTransparency}
          text={percent}
          onChange={(value) => set('transparency', value)}
        />
      </section>

      <section aria-label="Labels">
        <h3>Labels and values</h3>
        <Slider
          label="Size"
          of="of labels"
          min={6}
          max={42}
          step={1}
          value={Math.round(drawing().labelScale * LABEL_POINTS)}
          text={(points) => `${points} pt`}
          onChange={(value) => set('label_size', value)}
        />
        <ColorRow
          label="Letters"
          value={drawing().labelColor ?? 'default'}
          choices={['default', 0xffffff, 0x000000, 0xffff00, 0x00ffff]}
          onPick={(value) => set('label_color', value)}
        />
        <ColorRow
          label="Edge"
          value={drawing().labelOutline ?? 'default'}
          choices={['default', 'none', 0xffffff, 0x000000]}
          onPick={(value) => set('label_outline_color', value)}
        />
        <ColorRow
          label="Box"
          value={drawing().labelBackground ?? 'none'}
          choices={['none', 0xffffff, 0x000000, 0x202850]}
          onPick={(value) => set('label_bg_color', value)}
        />
        <Button onClick={() => app.setMode({ kind: 'labels' })}>Move labels by dragging</Button>
      </section>

      <section aria-label="Hydrogens">
        <h3>Hydrogens</h3>
        <SegmentedControl
          label="Hydrogens"
          options={[
            { value: 'all', label: 'All' },
            { value: 'polar', label: 'Polar' },
            { value: 'none', label: 'None' },
          ]}
          value={drawing().hydrogens}
          disabled={!hasHydrogens()}
          onChange={(value) => set('hydrogens', value)}
        />
        <p>
          {hasHydrogens()
            ? 'Polar ones are on nitrogen, oxygen or sulfur, and can form hydrogen bonds.'
            : 'No open file lists hydrogens. Most crystal structures don’t show them.'}
        </p>
      </section>

      <section aria-label="Renderer">
        <h3>Renderer</h3>
        <SegmentedControl
          label="Renderer"
          options={[
            { value: 'molstar', label: 'Mol*' },
            { value: 'heme', label: 'Heme' },
          ]}
          value={app.renderer().name}
          onChange={(name) => app.drawWith(name)}
        />
        <p>
          <Show
            when={app.renderer().trouble}
            fallback="Heme’s own renderer uses WebGPU, which newer browsers have. The scene stays as it is."
          >
            {(trouble) => <>Heme’s own renderer can’t run here. {trouble()}</>}
          </Show>
        </p>
      </section>
    </div>
  );
}

const WORDS = { default: 'Automatic', none: 'None' } as const;
type Choice = Rgb | keyof typeof WORDS;

/** A few colours to pick from, and any other. */
function ColorRow(props: {
  label: string;
  value: Choice;
  choices: readonly Choice[];
  onPick: (value: string) => void;
}) {
  const textOf = (choice: Choice) => (typeof choice === 'number' ? toHex(choice) : choice);
  return (
    <div class="color-row" role="group" aria-label={`${props.label} of labels`}>
      <span>{props.label}</span>
      <div class="swatches">
        <For each={props.choices}>
          {(choice) => {
            const name = typeof choice === 'number' ? toHex(choice) : WORDS[choice];
            return (
              <button
                type="button"
                class={['swatch', typeof choice === 'number' ? '' : `swatch-${choice}`]}
                style={typeof choice === 'number' ? { background: toHex(choice) } : {}}
                aria-label={name}
                aria-pressed={props.value === choice ? 'true' : 'false'}
                title={name}
                onClick={() => props.onPick(textOf(choice))}
              />
            );
          }}
        </For>
        <label class="swatch-custom">
          <input
            type="color"
            aria-label={`Another colour for ${props.label.toLowerCase()}`}
            title="Another colour"
            value={typeof props.value === 'number' ? toHex(props.value) : '#808080'}
            onChange={(event) => props.onPick(event.currentTarget.value)}
          />
        </label>
      </div>
    </div>
  );
}

function Slider(props: {
  label: string;
  /** What it is about, where the label alone doesn't say. */
  of?: string;
  min?: number;
  step?: number;
  max: number;
  value: number;
  text: (value: number) => string;
  onChange: (value: string) => void;
}) {
  return (
    <label class="slider">
      <span>{props.label}</span>
      <input
        type="range"
        aria-label={props.of ? `${props.label} ${props.of}` : undefined}
        min={props.min ?? 0}
        max={props.max}
        step={props.step ?? 0.01}
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      />
      <span class="options-value">{props.text(props.value)}</span>
    </label>
  );
}
