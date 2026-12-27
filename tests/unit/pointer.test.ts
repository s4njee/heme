import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import { Vec2 } from 'molstar/lib/mol-math/linear-algebra';
import { EmptyLoci, EveryLoci } from 'molstar/lib/mol-model/loci';
import { expect, test } from 'vitest';
import { lookAgain } from '../../src/engine/molstar/render/pointer';

/** A view whose background reading takes `looks` looks, and until then finds nothing. */
function slowView(looks: number, hit = true) {
  let left = looks;
  const found = { id: { objectId: 1, instanceId: 0, groupId: 0 }, position: undefined };
  return {
    asyncIdentify: () => ({ tryGet: () => (left-- > 0 ? 'pending' : undefined) }),
    identify: () => (left < 0 && hit ? found : undefined),
    getLoci: (id: unknown) => ({ loci: id ? EveryLoci : EmptyLoci }),
  } as unknown as Canvas3D;
}

const at = Vec2.create(5, 5);

test('a click waits for a reading that is still on its way', () => {
  expect(lookAgain(slowView(0), at)).toBe(EveryLoci);
  expect(lookAgain(slowView(8), at)).toBe(EveryLoci);
});

test('one slow look is not a reason to give up', () => {
  let clock = 0;
  expect(lookAgain(slowView(6), at, () => (clock += 1500))).toBe(EveryLoci);
});

test('a click on empty space still hits nothing', () => {
  expect(lookAgain(slowView(3, false), at)).toBe(EmptyLoci);
});

test('a reading that never ends does not hang the page', () => {
  let clock = 0;
  expect(lookAgain(slowView(Infinity), at, () => (clock += 10))).toBe(EmptyLoci);
});
