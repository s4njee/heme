import { describe, expect, test } from 'vitest';
import { blend, blendNormals, Gliding } from '../../src/engine/gpu/glide';
import { placeAt } from '../../src/engine/molstar/gliding';
import { Following } from '../../src/engine/molstar/render/webgpu/following';
import { foldNormal, unfoldNormal } from '../../src/engine/molstar/render/webgpu/normals';

/** Corners of a mesh, which all have the same normal. */
function mesh(places: readonly (readonly [number, number, number])[], normal: number) {
  const shape = new Float32Array(places.length * 5);
  places.forEach((place, i) => {
    shape.set(place, 5 * i);
    new Uint32Array(shape.buffer)[5 * i + 4] = normal;
  });
  return shape;
}

const normalsOf = (shape: Float32Array) =>
  Array.from({ length: shape.length / 5 }, (_, i) =>
    unfoldNormal(new Uint32Array(shape.buffer, shape.byteOffset)[5 * i + 4]!),
  );

describe('normals', () => {
  test('come out as they went in, on both sides', () => {
    for (const way of [
      [0, 0, 1],
      [0.6, 0, -0.8],
      [-0.48, 0.6, -0.64],
      [0, -1, 0],
    ] as const) {
      unfoldNormal(foldNormal(way[0], way[1], way[2])).forEach((v, i) =>
        expect(v).toBeCloseTo(way[i]!, 3),
      );
    }
  });

  test('turn on the way from one to another', () => {
    const [a, b] = [foldNormal(0, 0, 1), foldNormal(1, 0, 0)];
    const [x, y, z] = unfoldNormal(blendNormals(a, b, 0.5));
    expect(x).toBeCloseTo(z, 3);
    expect(y).toBeCloseTo(0, 3);
    expect(blendNormals(a, b, 0)).toBe(a);
    expect(blendNormals(a, b, 1)).toBe(b);
  });
});

describe('shapes between two others', () => {
  test('have their places in between, and other numbers as they were', () => {
    const a = Float32Array.of(0, 0, 0, 7);
    const out = new Float32Array(4);
    blend('spheres', a, Float32Array.of(2, 4, 6, 9), 0.25, out);
    expect([...out]).toEqual([0.5, 1, 1.5, 7]);
  });

  test('are drawn again whenever they move, and are still once the shape is another', () => {
    const still = { version: 1, shape: Float32Array.of(0, 0, 0, 1), read: () => still.shape };
    const gliding = new Gliding('spheres', still);
    expect(gliding.read()).toBe(still.shape);
    const frames = [still.shape, Float32Array.of(10, 0, 0, 1)];
    gliding.along({ count: 2, at: (i) => frames[i]! });
    const before = gliding.version;
    gliding.to(0.5);
    expect(gliding.version).not.toBe(before);
    expect(gliding.read()[0]).toBe(5);
    gliding.to(1);
    expect(gliding.read()[0]).toBe(10);
    still.version++;
    still.shape = Float32Array.of(3, 0, 0, 1);
    expect(gliding.glides).toBe(false);
    expect(gliding.read()[0]).toBe(3);
  });
});

test('a surface turns with the atoms under it', () => {
  const atoms = Float32Array.of(0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2);
  // A quarter turn around z, and a step to the side.
  const turned = Float32Array.of(5, 0, 0, 5, 2, 0, 3, 0, 0, 5, 0, 2);
  const shape = mesh([[3, 0, 0]], foldNormal(1, 0, 0));
  const leaders = { places: [atoms, turned], parts: [[0, 1, 2, 3]] };
  const following = new Following('mesh', shape, leaders, 0);
  expect(following.at(0)).toBe(shape);
  const there = following.at(1);
  [5, 3, 0].forEach((v, i) => expect(there[i]).toBeCloseTo(v, 3));
  normalsOf(there)[0]!.forEach((v, i) => expect(v).toBeCloseTo([0, 1, 0][i]!, 3));
});

test('a movement rests at both ends', () => {
  const at = (clock: number) => placeAt(clock, 4);
  expect(at(0)).toBe(0);
  expect(at(2)).toBeCloseTo(0.5);
  expect(at(4.4)).toBe(1);
  expect(at(6.8)).toBeCloseTo(0.5);
  expect(at(9.5)).toBe(0);
});
