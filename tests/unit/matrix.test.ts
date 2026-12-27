import { describe, expect, it } from 'vitest';
import { formatView, fromNumbers, toNumbers } from '../../src/commands/matrix';
import type { CameraView } from '../../src/engine';

const lens = { projection: 'perspective', fieldOfView: 45 } as const;
const view: CameraView = {
  position: [10, 20, 130],
  target: [10, 20, 30],
  up: [0, 1, 0],
  radius: 40,
  clipping: { near: 25, far: 35 },
};

describe('the numbers of a view', () => {
  it('are laid out as PyMOL has them', () => {
    expect(toNumbers(view, lens, 0)).toEqual([
      ...[1, 0, 0, 0, 1, 0, 0, 0, 1],
      ...[0, 0, -100],
      ...[10, 20, 30],
      ...[75, 135, -45],
    ]);
  });
  it('give the same view again, from any side', () => {
    const s = Math.SQRT1_2;
    const turned: CameraView = { ...view, position: [10 + 100 * s, 20, 30 + 100 * s] };
    const { view: again, lens: glass } = fromNumbers(toNumbers(turned, lens, 0));
    turned.position.forEach((one, i) => expect(again.position[i]).toBeCloseTo(one, 6));
    turned.target.forEach((one, i) => expect(again.target[i]).toBeCloseTo(one, 6));
    turned.up.forEach((one, i) => expect(again.up[i]).toBeCloseTo(one, 6));
    expect(again.clipping!.near).toBeCloseTo(25);
    expect(again.clipping!.far).toBeCloseTo(35);
    expect(glass).toEqual(lens);
  });
  it('from PyMOL keep things at the size they had, with a wider lens', () => {
    const numbers = [1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 4, -100, 0, 0, 0, 80, 120, -5];
    const { view: made, lens: glass } = fromNumbers(numbers);
    expect(glass).toEqual({ projection: 'perspective', fieldOfView: 15 });
    // What is at 3, 4 for the camera is not in the middle.
    expect(made.target).toEqual([-3, -4, 0]);
    const seen = (degrees: number, distance: number) =>
      Math.tan((degrees * Math.PI) / 360) * distance;
    expect(seen(15, made.position[2])).toBeCloseTo(seen(5, 100));
    expect(fromNumbers([...numbers.slice(0, 17), 20]).lens.projection).toBe('orthographic');
  });
  it('are explained when they are wrong', () => {
    expect(() => fromNumbers([1, 2, 3])).toThrow('18 numbers');
    expect(() => fromNumbers(Array(18).fill(1))).toThrow('have to be a rotation');
  });
  it('are printed as a command', () => {
    const text = formatView(toNumbers(view, lens, 0));
    expect(text).toMatch(/^set_view \(\\\n/);
    expect(text.split('\n')).toHaveLength(7);
    expect(text).not.toContain('-0.000');
  });
});
