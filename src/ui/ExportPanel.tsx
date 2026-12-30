import type { JSX } from '@solidjs/web';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  LARGEST_GIF,
  LIGHTING_NAMES,
  LIGHTINGS,
  MOVIE_KINDS,
  writeCaption,
  writeCitations,
} from '../commands/figure-commands';
import { type Look, LOOKS, type ViewState } from '../engine';
import { MOVIE_FORMATS, type MovieFormat } from '../media/encoder';
import { useApp } from '../state/app';
import { ask } from './analysis/asked';
import { copyText } from './picture';
import { Button } from './primitives/Button';
import { SegmentedControl } from './primitives/SegmentedControl';
import { Tabs } from './primitives/Tabs';
import { Toggle } from './primitives/Toggle';

const TABS = [
  { value: 'picture', label: 'Picture' },
  { value: 'movie', label: 'Movie' },
  { value: 'share', label: 'Save & share' },
] as const;

/** What to take out of Heme: pictures, movies, and the view itself. */
export function ExportPanel(props: { onClose: () => void }) {
  const app = useApp();
  const [tab, setTab] = createSignal<(typeof TABS)[number]['value']>('picture');
  return (
    <Show when={app.view()}>
      {(view) => (
        <section class="options view-panel export-panel" aria-label="Export">
          <Tabs
            label="Export"
            tabs={TABS}
            value={tab()}
            onChange={setTab}
            close={{ label: 'Close export', onClose: () => props.onClose() }}
          >
            <Switch>
              <Match when={tab() === 'picture'}>
                <PictureOptions view={view()} />
              </Match>
              <Match when={tab() === 'movie'}>
                <MovieOptions />
              </Match>
              <Match when={tab() === 'share'}>
                <ShareOptions />
              </Match>
            </Switch>
          </Tabs>
        </section>
      )}
    </Show>
  );
}

/** What files are called: the structures that are on screen. */
function createFilename() {
  const app = useApp();
  return (ending: string) => {
    const shown = app.objects().filter(({ enabled }) => enabled);
    return `${shown.map(({ name }) => name).join('-') || 'heme'}.${ending}`;
  };
}

// ── Pictures ─────────────────────────────────────────────────────────────────

const LOOK_LABELS: Readonly<Record<Look, string>> = {
  normal: 'Normal',
  outlined: 'Outlined',
  lines: 'Lines',
  comic: 'Comic',
};

/** Widths in centimetres are those that Nature and Science print. */
const SIZES = {
  screen: { label: 'As large as the view' },
  column: { label: 'Journal, one column (8.9 cm)', cm: 8.9 },
  page: { label: 'Journal, two columns (18.3 cm)', cm: 18.3 },
  slide: { label: 'Slide, 16:9 (1920 × 1080)', pixels: [1920, 1080] },
  poster: { label: 'Poster (40 cm)', cm: 40 },
} as const satisfies Record<
  string,
  { label: string; cm?: number; pixels?: readonly [number, number] }
>;
type SizeName = keyof typeof SIZES;

const DPIS = ['300', '600'] as const;
const CM_PER_INCH = 2.54;

function PictureOptions(props: { view: ViewState }) {
  const app = useApp();
  const filename = createFilename();
  const [size, setSize] = createSignal<SizeName>('screen');
  const [dpi, setDpi] = createSignal<(typeof DPIS)[number]>('300');
  const [background, setBackground] = createSignal<'screen' | 'white' | 'transparent'>('screen');
  const set = (name: string, value: string) => void app.do({ name: 'set', args: { name, value } });
  const cm = () => {
    const chosen = SIZES[size()];
    return 'cm' in chosen ? chosen.cm : null;
  };
  /** These take our own renderer, so turning one on brings that in. */
  const turn = (name: 'lamp' | 'lens' | 'field' | 'hollows', on: boolean) => {
    // Back to what it was at first. For lamps, asking lets small ligands shine as well.
    const how = name === 'lens' ? 'auto' : 'on';
    const command = { name, args: { selection: on ? how : 'off' } } as const;
    void (on ? app.doInOurs(command) : app.do(command));
  };
  const lighting = () =>
    LIGHTING_NAMES.find((name) =>
      Object.entries(LIGHTINGS[name].options).every(
        ([key, value]) => props.view[key as keyof ViewState] === value,
      ),
    ) ?? null;

  const choose = (name: SizeName) => {
    setSize(name);
    if (name === 'poster') setDpi('300');
    // Paper is white, and dark pictures on it take a lot of ink.
    if ('cm' in SIZES[name] && background() === 'screen') setBackground('white');
  };
  const pixels = (): { width?: string; height?: string } => {
    const chosen = SIZES[size()];
    if ('pixels' in chosen) {
      return { width: String(chosen.pixels[0]), height: String(chosen.pixels[1]) };
    }
    const wide = cm();
    return wide === null ? {} : { width: String(Math.round((wide / CM_PER_INCH) * Number(dpi()))) };
  };
  const behind = () => (background() === 'screen' ? {} : { background: background() });
  const save = () => {
    const wide = cm();
    const how = wide === null ? pixels() : { width: `${wide}cm`, dpi: dpi() };
    void app.do({ name: 'png', args: { filename: filename('png'), ...how, ...behind() } });
  };

  return (
    <div class="view-groups">
      <section aria-label="Style">
        <h3>Style</h3>
        <SegmentedControl
          label="Style"
          options={LOOKS.map((value) => ({ value, label: LOOK_LABELS[value] }))}
          value={props.view.look}
          onChange={(look) => set('ray_trace_mode', String(LOOKS.indexOf(look)))}
        />
        <Toggle
          label="Soft shadows"
          on={props.view.shadows}
          onChange={(on) => set('ray_shadows', on ? 'on' : 'off')}
        />
        <Toggle
          label="Darken pockets"
          on={props.view.occlusion}
          onChange={(on) => set('ambient_occlusion_mode', on ? 'on' : 'off')}
        />
        <Toggle
          label="Fade what is far away"
          on={props.view.fog}
          onChange={(on) => set('depth_cue', on ? 'on' : 'off')}
        />
      </section>

      <section aria-label="Light">
        <h3>Light</h3>
        <SegmentedControl
          label="Light"
          options={LIGHTING_NAMES.map((value) => ({ value, label: LIGHTINGS[value].label }))}
          value={lighting()}
          onChange={(name) => void app.do({ name: 'lighting', args: { name } })}
        />
        <LightSlider name="ambient" label="From all sides" value={props.view.ambient} />
        <LightSlider name="direct" label="From one side" value={props.view.direct} />
        <LightSlider name="specular" label="Shine" value={props.view.specular} />
        <LightSlider
          name="shininess"
          label="Sharpness"
          value={props.view.shininess}
          max={100}
          disabled={props.view.specular === 0}
        />
        <Toggle
          label="Light from the ligand"
          on={props.view.lamp !== ''}
          onChange={(on) => turn('lamp', on)}
        />
        <Show when={props.view.lamp !== ''}>
          <LightSlider
            name="lampBrightness"
            label="Lamp"
            value={props.view.lampBrightness}
            max={3}
          />
        </Show>
        <Toggle
          label="Close-up lens"
          on={props.view.lens !== ''}
          onChange={(on) => turn('lens', on)}
        />
        <Show when={props.view.lens !== ''}>
          <LightSlider name="lensBlur" label="Blur" value={props.view.lensBlur} max={3} />
        </Show>
        <Toggle
          label="Electric field lines"
          on={props.view.field !== ''}
          onChange={(on) => turn('field', on)}
        />
        <Show when={props.view.field !== ''}>
          <LightSlider name="fieldSpeed" label="Sparks" value={props.view.fieldSpeed} max={3} />
        </Show>
        <Toggle
          label="Channels and pockets"
          on={props.view.hollows !== ''}
          onChange={(on) => turn('hollows', on)}
        />
        <Show when={props.view.hollows !== ''}>
          {/* Looking for hollows takes a moment, so it waits until the slider is let go. */}
          <label class="slider">
            <span>Widest</span>
            <input
              type="range"
              min="8"
              max="100"
              step="2"
              value={props.view.hollowWidth}
              onChange={(event) => set('hollow_width', event.currentTarget.value)}
            />
            <span class="options-value">{props.view.hollowWidth} Å</span>
          </label>
        </Show>
        <Show
          when={
            (props.view.lamp || props.view.lens || props.view.field || props.view.hollows) &&
            app.renderer().name !== 'heme'
          }
        >
          <p>Only Heme’s own renderer can show all of this. {app.renderer().trouble}</p>
          <Show when={!app.renderer().trouble}>
            <Button onClick={() => app.drawWith('heme')}>Use Heme’s renderer</Button>
          </Show>
        </Show>
      </section>

      <section aria-label="Picture">
        <h3>Picture</h3>
        <Choice label="Size" value={size()} onChange={choose}>
          <For each={Object.keys(SIZES) as SizeName[]}>
            {(name) => <option value={name}>{SIZES[name].label}</option>}
          </For>
        </Choice>
        {/* A poster is seen from further away, and 600 dpi would be more than a GPU can draw. */}
        <Show when={cm() !== null && size() !== 'poster'}>
          <SegmentedControl
            label="Resolution"
            options={DPIS.map((value) => ({ value, label: `${value} dpi` }))}
            value={dpi()}
            onChange={setDpi}
          />
        </Show>
        <SegmentedControl
          label="Background of the picture"
          options={[
            { value: 'screen', label: 'On screen' },
            { value: 'white', label: 'White' },
            { value: 'transparent', label: 'None' },
          ]}
          value={background()}
          onChange={setBackground}
        />
        <div class="button-row">
          <Button primary onClick={save}>
            Save PNG
          </Button>
          <Button
            onClick={() => void app.do({ name: 'copy_image', args: { ...pixels(), ...behind() } })}
          >
            Copy
          </Button>
        </div>
      </section>

      <Quote title="Caption" text={ask(app, writeCaption).value ?? ''} />
    </div>
  );
}

/** Settings with another name than the option they change. */
const SETTING: Readonly<Record<string, string>> = {
  lampBrightness: 'lamp_brightness',
  lensBlur: 'lens_blur',
  fieldSpeed: 'field_speed',
};

function LightSlider(props: {
  name:
    'ambient' | 'direct' | 'specular' | 'shininess' | 'lampBrightness' | 'lensBlur' | 'fieldSpeed';
  label: string;
  value: number;
  max?: number;
  disabled?: boolean;
}) {
  const app = useApp();
  const max = () => props.max ?? 1;
  return (
    <label class="slider">
      <span>{props.label}</span>
      <input
        type="range"
        min="0"
        max={max()}
        step={max() / 20}
        value={props.value}
        disabled={props.disabled}
        onInput={(event) => {
          const change = { [props.name]: event.currentTarget.valueAsNumber };
          app.navigate((engine) => engine.configure(change));
        }}
        onChange={(event) => {
          const { value } = event.currentTarget;
          void app.do({ name: 'set', args: { name: SETTING[props.name] ?? props.name, value } });
        }}
      />
      <span class="options-value">{Math.round((props.value / max()) * 100)}%</span>
    </label>
  );
}

// ── Movies ───────────────────────────────────────────────────────────────────

const KIND_LABELS = {
  turntable: 'Turn',
  rock: 'Rock',
  scenes: 'Scenes',
  movement: 'Move',
} as const;
const KIND_SUMMARIES = {
  turntable: 'Once around. It ends where it starts, so it can be played in a loop.',
  rock: 'From side to side and back, to show depth.',
  scenes: 'From each stored scene to the next, in the order of the strip.',
  movement: 'What moves goes there and back once, so it can be played in a loop. The camera stays.',
} as const;

const VIDEO_SIZES = ['1280 × 720', '1920 × 1080', '1080 × 1080'];
const GIF_SIZES = ['480 × 270', `${LARGEST_GIF} × ${(LARGEST_GIF * 9) / 16}`, '480 × 480'];

function MovieOptions() {
  const app = useApp();
  const filename = createFilename();
  const [kind, setKind] = createSignal<(typeof MOVIE_KINDS)[number]>('turntable');
  const [chosenSeconds, setSeconds] = createSignal<number | null>(null);
  const [format, setFormat] = createSignal<MovieFormat>('mp4');
  const [size, setSize] = createSignal(0);
  const sizes = () => (format() === 'gif' ? GIF_SIZES : VIDEO_SIZES);
  const usual = () =>
    ({ turntable: 8, rock: 4, scenes: app.scenes().length * 3 - 2, movement: 10 })[kind()];
  const seconds = () => chosenSeconds() ?? Math.max(1, usual());
  const moves = () => app.objects().some(({ between, enabled }) => between && enabled);
  const lacksScenes = () => kind() === 'scenes' && app.scenes().length < 2;
  const film = () => {
    const [width, height] = sizes()[size()]!.split(' × ') as [string, string];
    const args = { filename: filename(format()), kind: kind(), seconds: String(seconds()) };
    void app.do({ name: 'movie', args: { ...args, width, height } });
  };
  return (
    <div class="view-groups">
      <section aria-label="Movement">
        <h3>What moves</h3>
        <SegmentedControl
          label="Kind of movie"
          options={MOVIE_KINDS.filter((one) => one !== 'movement' || moves()).map((value) => ({
            value,
            label: KIND_LABELS[value],
          }))}
          value={kind()}
          onChange={(next) => {
            setKind(next);
            setSeconds(null);
          }}
        />
        <p>
          {lacksScenes()
            ? 'Store at least two scenes first, for the movie to go between.'
            : KIND_SUMMARIES[kind()]}
        </p>
        <label class="slider">
          <span>Length</span>
          <input
            type="range"
            min="1"
            max={Math.max(30, usual())}
            value={seconds()}
            onInput={(event) => setSeconds(event.currentTarget.valueAsNumber)}
          />
          <span class="options-value">{seconds()} s</span>
        </label>
      </section>
      <section aria-label="File">
        <h3>File</h3>
        <SegmentedControl
          label="Format"
          options={MOVIE_FORMATS.map((value) => ({
            value,
            label: { mp4: 'MP4', webm: 'WebM', gif: 'GIF' }[value],
          }))}
          value={format()}
          onChange={setFormat}
        />
        <Choice label="Size" value={String(size())} onChange={(value) => setSize(Number(value))}>
          <For each={sizes()}>{(label, i) => <option value={String(i())}>{label}</option>}</For>
        </Choice>
        <Show
          when={app.filming()}
          fallback={
            <Button primary disabled={app.busy() || lacksScenes()} onClick={film}>
              Save movie
            </Button>
          }
        >
          <p role="status">{app.activity()}</p>
          <Button onClick={() => app.stopFilming()}>Stop</Button>
        </Show>
      </section>
    </div>
  );
}

// ── Sessions, links and sources ──────────────────────────────────────────────

function ShareOptions() {
  const app = useApp();
  const filename = createFilename();
  return (
    <div class="view-groups">
      <section aria-label="Session">
        <h3>Session</h3>
        <p>A file with everything as it is. Drop it on Heme to go on, here or elsewhere.</p>
        <Button
          primary
          onClick={() => void app.do({ name: 'save', args: { filename: filename('heme') } })}
        >
          Save session
        </Button>
      </section>
      <section aria-label="Link">
        <h3>Link</h3>
        <p>Opens this view for anyone who has it. All of it is in the link: nothing is uploaded.</p>
        <Button onClick={() => void app.do({ name: 'share', args: {} })}>Copy link</Button>
      </section>
      <Quote
        title="What to cite"
        text={ask(app, (engine) => writeCitations(engine).join('\n')).value ?? ''}
      />
    </div>
  );
}

/** A text to take along. */
function Quote(props: { title: string; text: string }) {
  const [copied, setCopied] = createSignal('');
  return (
    <Show when={props.text}>
      <section aria-label={props.title}>
        <h3>{props.title}</h3>
        <div class="quote" tabindex={0} role="group" aria-label={`${props.title}, to copy`}>
          <For each={props.text.split('\n')}>{(line) => <p>{line}</p>}</For>
        </div>
        <Button
          onClick={() => void copyText(props.text).then((done) => done && setCopied(props.text))}
        >
          {copied() === props.text ? 'Copied' : 'Copy text'}
        </Button>
      </section>
    </Show>
  );
}

function Choice<T extends string>(props: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  children: JSX.Element;
}) {
  return (
    <label class="slider">
      <span>{props.label}</span>
      <select
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value as T)}
      >
        {props.children}
      </select>
    </label>
  );
}
