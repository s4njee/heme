import { createMemo, createSignal, For, Show } from 'solid-js';
import { describeResidue, shortResidue } from '../../analysis/names';
import { COARSE, FURTHEST } from '../../commands/density-commands';
import type { DensityStyle, DensitySummary, ResidueRef } from '../../engine';
import { toHex } from '../../engine/color';
import { levelText, MAP_NAMES } from '../../engine/density';
import { densityNotes, densitySupport, insideContour, levelNote } from '../../learn/density';
import { ligandsIn, type Scope, selectionOf } from '../../state/analysis';
import { useApp } from '../../state/app';
import { Button, IconButton } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { target } from '../shortcuts';
import { ask } from './asked';
import { ScopeSelect } from './ScopeSelect';

/** A list to choose from has to end somewhere. */
const MOST_LIGANDS = 60;

/** The data behind a structure, and how to read it (E14-S1 to S3). */
export function Density(props: { scopes: readonly Scope[] }) {
  const app = useApp();
  const drawn = () => app.densities();
  return (
    <>
      <Chooser scopes={props.scopes} />
      <For each={drawn()} keyed={({ name }) => name}>
        {(one) => <OneMap density={one()} />}
      </For>
      <Show when={drawn().length > 0}>
        <Look densities={drawn()} />
      </Show>
      <Explainer cryo={isCryo()} />
    </>
  );

  /** The maps say it once they are there; before that, the way the structure was measured does. */
  function isCryo(): boolean {
    if (drawn().length > 0) return drawn().some(({ map }) => map === 'em');
    const on = app.objects().findLast(({ enabled }) => enabled);
    return /microscopy/i.test(on?.experiment?.method ?? '');
  }
}

/** What to show it around: a ligand, what is selected, or a part of the structure. */
function Chooser(props: { scopes: readonly Scope[] }) {
  const app = useApp();
  const [chosen, setChosen] = createSignal('');
  const ligands = createMemo<readonly ResidueRef[]>(() => {
    const wanted = ligandsIn(app.objects());
    return wanted ? (ask(app, (engine) => engine.residues(wanted)).value ?? []) : [];
  });
  const parts = () => props.scopes.filter(({ selection }) => selection !== '');
  const selected = () => target(app).selection;
  const part = () =>
    parts().some(({ selection }) => selection === chosen())
      ? chosen()
      : (selected() ?? parts()[0]?.selection ?? '');
  const show = (selection: string) => {
    void app.do({ name: 'density', args: { selection } }).then((worked) => {
      // Mesh around a ligand is too fine to see from where the whole molecule fits.
      if (worked && app.densities().every(({ radius }) => radius !== null))
        void app.do({ name: 'zoom', args: { selection } });
    });
  };
  return (
    <section class="analysis-part" aria-label="Show density">
      <h3>Show density around</h3>
      <Show when={ligands().length > 0}>
        <div class="choices">
          <For each={ligands().slice(0, MOST_LIGANDS)} keyed={selectionOf}>
            {(ligand) => (
              <button
                type="button"
                title={describeResidue(ligand(), true)}
                disabled={app.busy()}
                onClick={() => show(selectionOf(ligand()))}
              >
                {shortResidue(ligand())}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="scope-pair">
        <ScopeSelect
          label="Show density around"
          scopes={parts()}
          value={part()}
          onChange={setChosen}
        />
        <Button disabled={app.busy() || part() === ''} onClick={() => show(part())}>
          Show density
        </Button>
      </div>
    </section>
  );
}

/** One map, with its level and what that means. */
function OneMap(props: { density: DensitySummary }) {
  const app = useApp();
  /** Where the slider is while it moves. */
  const [moving, setMoving] = createSignal<number | null>(null);
  const level = () => moving() ?? props.density.level;
  const heights = createMemo(() => {
    const { name, map } = props.density;
    return map === 'fo-fc' ? [] : (app.ask((engine) => engine.densityAt(name)) ?? []);
  });
  const support = () => {
    const { map, coarse } = props.density;
    if (coarse) return map === 'fo-fc' ? null : COARSE;
    if (map === 'em') return insideContour(heights(), level());
    return map === '2fo-fc' ? (densitySupport(heights())?.text ?? null) : null;
  };
  const note = () => {
    const { map } = props.density;
    return map === 'em' ? null : levelNote(map, level());
  };
  const isUsual = () => props.density.level === props.density.usualLevel;
  const set = (value: number) => {
    setMoving(null);
    void app.do({ name: 'isolevel', args: { name: props.density.name, level: String(value) } });
  };
  return (
    <section class="analysis-part density" aria-label={props.density.name}>
      <header>
        <h3>
          <For each={props.density.colors}>
            {(color) => <span class="key" style={{ background: toHex(color) }} />}
          </For>
          {`${MAP_NAMES[props.density.map]}, ${props.density.entry.toUpperCase()}`}
        </h3>
        <IconButton
          icon={props.density.enabled ? 'eye' : 'eyeOff'}
          label={`${props.density.enabled ? 'Hide' : 'Show'} ${props.density.name}`}
          onClick={() =>
            void app.do({
              name: props.density.enabled ? 'disable' : 'enable',
              args: { name: props.density.name },
            })
          }
        />
        <IconButton
          icon="close"
          label={`Delete ${props.density.name}`}
          onClick={() => void app.do({ name: 'delete', args: { name: props.density.name } })}
        />
      </header>
      <label class="slider">
        <span>Level</span>
        <input
          type="range"
          aria-label={`Level of ${props.density.name}`}
          min={props.density.levels.low}
          max={props.density.levels.high}
          step={props.density.levels.step}
          value={level()}
          onInput={(event) => setMoving(event.currentTarget.valueAsNumber)}
          onChange={(event) => set(event.currentTarget.valueAsNumber)}
        />
        <span class="options-value">
          {`${props.density.map === 'fo-fc' ? '±' : ''}${levelText({ map: props.density.map, level: level() })}`}
        </span>
      </label>
      <Show when={note()}>{(text) => <p>{text()}</p>}</Show>
      <Show when={support()}>{(text) => <p class="density-support">{text()}</p>}</Show>
      <Show when={!isUsual()}>
        <Button onClick={() => set(props.density.usualLevel)}>
          {`Back to ${levelText({ map: props.density.map, level: props.density.usualLevel })}, the ${props.density.map === 'em' ? 'recommended' : 'usual'} level`}
        </Button>
      </Show>
    </section>
  );
}

/** What all of the maps share. */
function Look(props: { densities: readonly DensitySummary[] }) {
  const app = useApp();
  const [moving, setMoving] = createSignal<number | null>(null);
  const near = () => props.densities.find(({ radius }) => radius !== null);
  const style = () => props.densities[0]!.style;
  const radius = () => moving() ?? near()?.radius ?? 0;
  const apply = (change: { style?: DensityStyle; radius?: number }) => {
    setMoving(null);
    const args = {
      style: change.style ?? style(),
      ...(change.radius === undefined ? {} : { radius: String(change.radius) }),
    };
    const command = { name: 'contour', args } as const;
    void (args.style === 'mist' ? app.doInOurs(command) : app.do(command));
  };
  return (
    <section class="analysis-part" aria-label="How density is drawn">
      <SegmentedControl
        label="Draw density as"
        options={[
          { value: 'mesh', label: 'Mesh' },
          { value: 'surface', label: 'Surface' },
          { value: 'mist', label: 'Mist' },
        ]}
        value={style()}
        onChange={(next) => apply({ style: next })}
      />
      <Show when={near()}>
        <label class="slider">
          <span>Radius</span>
          <input
            type="range"
            aria-label="How far from the atoms to draw density"
            min="1"
            max={FURTHEST}
            step="0.5"
            value={radius()}
            onInput={(event) => setMoving(event.currentTarget.valueAsNumber)}
            onChange={(event) => apply({ radius: event.currentTarget.valueAsNumber })}
          />
          <span class="options-value">{`${radius().toFixed(1)} Å`}</span>
        </label>
      </Show>
    </section>
  );
}

function Explainer(props: { cryo: boolean }) {
  return (
    <section class="analysis-part" aria-label="How to read a density map">
      <h3>How to read it</h3>
      <For each={densityNotes(props.cryo ? 'em' : 'x-ray')} keyed={({ title }) => title}>
        {(note, i) => (
          <details open={i() === 0}>
            <summary>{note().title}</summary>
            <p>{note().text}</p>
          </details>
        )}
      </For>
    </section>
  );
}
