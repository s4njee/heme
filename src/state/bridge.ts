import { type Accessor, createSignal } from 'solid-js';
import type { Engine, EngineEvents, ViewState } from '../engine';

/**
 * Engine events as Solid signals. Only small, display-sized values cross this line: atoms and
 * geometry stay in the engine.
 */
export function createEngineBridge(): EngineBridge {
  const [objects, setObjects] = createSignal<EngineEvents['objects']>([]);
  const [selections, setSelections] = createSignal<EngineEvents['selections']>([]);
  const [measurements, setMeasurements] = createSignal<EngineEvents['measurements']>([]);
  const [interactions, setInteractions] = createSignal<EngineEvents['interactions']>([]);
  const [densities, setDensities] = createSignal<EngineEvents['densities']>([]);
  const [focused, setFocused] = createSignal<EngineEvents['focus']>(null);
  const [comparison, setComparison] = createSignal<EngineEvents['comparison']>(null);
  const [view, setView] = createSignal<ViewState | null>(null);
  const [hover, setHover] = createSignal<EngineEvents['hover']>(null);
  const [contextLost, setContextLost] = createSignal(false);

  return {
    objects,
    selections,
    measurements,
    interactions,
    densities,
    focused,
    comparison,
    view,
    hover,
    contextLost,
    connect(engine) {
      setObjects(engine.objects());
      setSelections(engine.selections());
      setMeasurements(engine.measurements());
      setInteractions(engine.interactions());
      setDensities(engine.densities());
      setFocused(engine.focused());
      setComparison(engine.comparison());
      setView(engine.view());
      setHover(null);
      setContextLost(false);
      const stops = [
        engine.on('objects', (value) => setObjects(value)),
        engine.on('selections', (value) => setSelections(value)),
        engine.on('measurements', (value) => setMeasurements(value)),
        engine.on('interactions', (value) => setInteractions(value)),
        engine.on('densities', (value) => setDensities(value)),
        engine.on('focus', (value) => setFocused(value)),
        engine.on('comparison', (value) => setComparison(value)),
        engine.on('view', (value) => setView(value)),
        engine.on('hover', (value) => setHover(value)),
        engine.on('context', (value) => setContextLost(value === 'lost')),
      ];
      return () => stops.forEach((stop) => stop());
    },
  };
}

export interface EngineBridge {
  readonly objects: Accessor<EngineEvents['objects']>;
  readonly selections: Accessor<EngineEvents['selections']>;
  readonly measurements: Accessor<EngineEvents['measurements']>;
  readonly interactions: Accessor<EngineEvents['interactions']>;
  /** Maps from the experiments, where they were asked for. */
  readonly densities: Accessor<EngineEvents['densities']>;
  /** The ligand or interface that is shown up close. */
  readonly focused: Accessor<EngineEvents['focus']>;
  /** The two structures that were aligned last. */
  readonly comparison: Accessor<EngineEvents['comparison']>;
  /** Null until the 3D view has started. */
  readonly view: Accessor<ViewState | null>;
  readonly hover: Accessor<EngineEvents['hover']>;
  readonly contextLost: Accessor<boolean>;
  connect(engine: Engine): () => void;
}
