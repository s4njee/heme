import { createRoot, flush } from 'solid-js';
import { expect, it } from 'vitest';
import type { AtomInfo, Engine, EngineEvents, SelectionSummary, ViewState } from '../../src/engine';
import { Emitter } from '../../src/engine/emitter';
import { createEngineBridge } from '../../src/state/bridge';

it('turns engine events into signals until disconnected', () => {
  createRoot((dispose) => {
    const events = new Emitter<EngineEvents>();
    const engine = {
      on: events.on.bind(events),
      objects: () => [],
      selections: () => [],
      measurements: () => [],
      interactions: () => [],
      densities: () => [],
      focused: () => null,
      comparison: () => null,
      view: () => ({ projection: 'perspective' }),
    } as unknown as Engine;
    const bridge = createEngineBridge();
    const disconnect = bridge.connect(engine);
    const atom = { object: '4hhb', residueName: 'HIS' } as AtomInfo;

    events.emit('hover', atom);
    events.emit('context', 'lost');
    events.emit('selections', [{ name: 'sele' } as SelectionSummary]);
    events.emit('view', { projection: 'orthographic' } as ViewState);
    flush();
    expect(bridge.hover()).toBe(atom);
    expect(bridge.contextLost()).toBe(true);
    expect(bridge.selections()).toHaveLength(1);
    expect(bridge.view()?.projection).toBe('orthographic');

    events.emit('context', 'restored');
    disconnect();
    events.emit('hover', null);
    flush();
    expect(bridge.contextLost()).toBe(false);
    expect(bridge.hover()).toBe(atom);
    dispose();
  });
});
