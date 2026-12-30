import { Show } from 'solid-js';
import type { Representation } from '../engine';
import { useApp } from '../state/app';
import { PRESET_NAMES, type PresetName, PRESETS } from '../commands/presets';
import { WHOLE_LOOK_NAMES, WHOLE_LOOKS } from '../commands/figure-commands';
import { ColorMenu } from './ColorChoices';
import { IconButton } from './primitives/Button';
import { MenuButton } from './primitives/Menu';
import { SegmentedControl } from './primitives/SegmentedControl';

export type Overlay = 'view' | 'export';

const STYLES = [
  { value: 'cartoon', label: 'Cartoon' },
  { value: 'sticks', label: 'Sticks' },
  { value: 'spheres', label: 'Spheres' },
  { value: 'surface', label: 'Surface' },
] as const satisfies readonly { value: Representation; label: string }[];
type Style = (typeof STYLES)[number]['value'];

/** Selections can be long, and tooltips stay on one line. */
const shorten = (command: string) =>
  command.length > 40 ? `${command.slice(0, 39).trimEnd()}…` : command;

export function Toolbar(props: {
  sidebar: boolean;
  onShowSidebar: () => void;
  console: boolean;
  onToggleConsole: () => void;
  /** Which panel lies over the view. */
  overlay: Overlay | null;
  onToggleOverlay: (overlay: Overlay) => void;
}) {
  const app = useApp();
  const enabled = () => app.objects().filter((object) => object.enabled);
  const style = (): Style | null => {
    const shown = new Set(enabled().flatMap((object) => object.polymerRepresentations));
    return shown.size === 1 ? (STYLES.find(({ value }) => shown.has(value))?.value ?? null) : null;
  };
  const applyToEnabled = (name: PresetName) => {
    if (enabled().length === app.objects().length) {
      return void app.do({ name: 'preset', args: { name } });
    }
    for (const { name: object } of enabled()) {
      void app.do({ name: 'preset', args: { name, object } });
    }
  };
  return (
    <header class="toolbar">
      <Show when={!props.sidebar}>
        <IconButton
          icon="sidebar"
          label="Show sidebar"
          tooltip="start"
          onClick={() => props.onShowSidebar()}
        />
      </Show>
      <div class="toolbar-title">
        <Show when={enabled().at(-1)} fallback={<span>No structure</span>}>
          {(object) => (
            <>
              <strong>{object().name.toUpperCase()}</strong>
              <Show when={object().title !== object().name}>
                <span title={object().title}>{object().title}</span>
              </Show>
            </>
          )}
        </Show>
      </div>
      <IconButton
        icon="undo"
        label={app.steps().undo === null ? 'Undo' : `Undo ${shorten(app.steps().undo!)}`}
        disabled={app.steps().undo === null}
        onClick={() => void app.do({ name: 'undo', args: {} })}
      />
      <IconButton
        icon="redo"
        label={app.steps().redo === null ? 'Redo' : `Redo ${shorten(app.steps().redo!)}`}
        disabled={app.steps().redo === null}
        onClick={() => void app.do({ name: 'redo', args: {} })}
      />
      <SegmentedControl
        label="Show the protein as"
        options={STYLES}
        value={style()}
        disabled={!enabled().some((object) => object.chainCount > 0)}
        onChange={(representation) =>
          void app.do({ name: 'as', args: { representation, selection: 'polymer' } })
        }
      />
      <ColorMenu />
      <MenuButton
        icon="grid"
        label="Presets"
        tooltip
        disabled={enabled().length === 0}
        items={PRESET_NAMES.map((name) => ({
          label: PRESETS[name].label,
          detail: PRESETS[name].summary,
          onSelect: () => applyToEnabled(name),
        }))}
      />
      <MenuButton
        icon="sparkle"
        label="Look"
        tooltip
        disabled={enabled().length === 0}
        items={[
          {
            label: 'Plain',
            detail: 'colours and light as they are',
            current: app.view()?.art === 'none',
            onSelect: () => void app.do({ name: 'look', args: { name: 'off' } }),
          },
          ...WHOLE_LOOK_NAMES.map((name) => ({
            label: WHOLE_LOOKS[name].label,
            detail: WHOLE_LOOKS[name].summary,
            current: app.view()?.art === name,
            onSelect: () => void app.doInOurs({ name: 'look', args: { name } }),
          })),
        ]}
      />
      <IconButton
        icon="ruler"
        label="Measure"
        pressed={app.mode()?.kind === 'measure'}
        disabled={enabled().length === 0 && app.mode() === null}
        onClick={() => (app.mode()?.kind === 'measure' ? app.setMode(null) : app.measure())}
      />
      <IconButton
        icon="chart"
        label="Analysis"
        pressed={app.analysis() !== null}
        disabled={enabled().length === 0 && app.analysis() === null}
        onClick={() => app.analyse(app.analysis() ? null : 'closeup')}
      />
      <IconButton
        icon="question"
        label="Learn"
        pressed={app.learning() !== null}
        onClick={() => app.learn(app.learning() ? null : 'about')}
      />
      <IconButton
        icon="sliders"
        label="View options"
        pressed={props.overlay === 'view'}
        onClick={() => props.onToggleOverlay('view')}
      />
      <IconButton
        icon="share"
        label="Export"
        pressed={props.overlay === 'export'}
        disabled={enabled().length === 0 && props.overlay !== 'export'}
        onClick={() => props.onToggleOverlay('export')}
      />
      <IconButton
        icon="sequence"
        label="Sequence"
        pressed={app.view()?.sequence ?? false}
        onClick={() => {
          const value = app.view()?.sequence ? 'off' : 'on';
          void app.do({ name: 'set', args: { name: 'seq_view', value } });
        }}
      />
      <IconButton
        icon="terminal"
        label="Command line"
        pressed={props.console}
        onClick={() => props.onToggleConsole()}
      />
    </header>
  );
}
