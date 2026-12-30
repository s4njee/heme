import { expect, it } from 'vitest';
import { Pace } from '../../src/engine/gpu/pace';

/** Pictures one after another, `each` milliseconds apart. */
function move(pace: Pace, each: number, count: number, from = 0): void {
  for (let i = 0; i < count; i++) pace.drew(from + i * each);
}

it('notices a graphics card that falls behind, and remembers it', () => {
  const pace = new Pace();
  move(pace, 50, 5);
  expect(pace.slow).toBe(false);
  move(pace, 50, 20, 250);
  expect(pace.slow).toBe(true);
  move(pace, 16, 100, 2000);
  expect(pace.slow).toBe(true);
});

it('doesn’t mistake pauses for slowness', () => {
  const pace = new Pace();
  move(pace, 17, 200);
  // One long wait while something loads.
  move(pace, 17, 200, 9000);
  for (let i = 0; i < 100; i++) {
    pace.rest();
    pace.drew(20_000 + i * 200);
  }
  expect(pace.slow).toBe(false);
});
