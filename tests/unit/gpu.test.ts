import { Spheres } from 'molstar/lib/mol-geo/geometry/spheres/spheres';
import { SpheresBuilder } from 'molstar/lib/mol-geo/geometry/spheres/spheres-builder';
import { createMergedRenderObject, createRenderObject } from 'molstar/lib/mol-gl/render-object';
import type { Representation } from 'molstar/lib/mol-repr/representation';
import { Color } from 'molstar/lib/mol-util/color';
import { ParamDefinition } from 'molstar/lib/mol-util/param-definition';
import { ValueCell } from 'molstar/lib/mol-util/value-cell';
import { Subject } from 'rxjs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Column, Drawable, Eye, Finish } from '../../src/engine/gpu/drawable';
import { facesFrom } from '../../src/engine/gpu/lamps';
import { blurOf, placeInLens, throughLens } from '../../src/engine/gpu/lens';
import { invert, jitter, multiply, partsOf, projectionFor } from '../../src/engine/gpu/matrix';
import { Store } from '../../src/engine/gpu/store';
import { MolstarDrawable } from '../../src/engine/molstar/render/webgpu/drawables';
import { foldNormal } from '../../src/engine/molstar/render/webgpu/normals';
import { GpuScene } from '../../src/engine/molstar/render/webgpu/scene';

const times = (m: ArrayLike<number>, v: readonly number[]) =>
  [0, 1, 2, 3].map((row) => v.reduce((sum, x, i) => sum + m[i * 4 + row]! * x, 0));
/** Where a point lands in the picture, and its depth. */
const seen = (m: ArrayLike<number>, v: readonly number[]) => {
  const [x, y, z, w] = times(m, v) as [number, number, number, number];
  return [x / w, y / w, z / w] as const;
};

/** WebGL's projection for a square picture, with the near plane at 1 and the far plane at 100. */
// prettier-ignore
const usual = [
  2, 0, 0, 0,
  0, 2, 0, 0,
  0, 0, -101 / 99, -1,
  0, 0, -200 / 99, 0,
];
const size = { width: 800, height: 600 };
const whole = { x: 0, y: 0, ...size, of: size };

describe('matrices', () => {
  it('can be turned around', () => {
    const m = [0, 2, 0, 0, -3, 0, 0, 0, 0, 0, 0.5, 0, 7, -8, 9, 1];
    multiply(m, invert(m)).forEach((one, i) => expect(one).toBeCloseTo(i % 5 === 0 ? 1 : 0, 10));
    expect(() => invert(new Float64Array(16))).toThrow();
  });
  it('have depth from 1 at the near plane to 0 at the far one', () => {
    const m = projectionFor(usual, whole);
    expect(seen(m, [0, 0, -1, 1])[2]).toBeCloseTo(1, 10);
    expect(seen(m, [0, 0, -100, 1])[2]).toBeCloseTo(0, 10);
    expect(seen(m, [0.3, -0.2, -2, 1])[0]).toBeCloseTo(0.3, 10);
  });
  it('can show a part of a picture where the whole one has it', () => {
    const point = [0.4, 0.7, -3, 1];
    const pixelIn = (m: ArrayLike<number>, { x, y, width, height }: typeof whole) => {
      const [u, v] = seen(m, point);
      return [x + ((u + 1) / 2) * width, y + ((1 - v) / 2) * height];
    };
    const part = { x: 300, y: 50, width: 200, height: 250, of: size };
    const [x, y] = pixelIn(projectionFor(usual, whole), whole);
    const [again, down] = pixelIn(projectionFor(usual, part), part);
    expect(again).toBeCloseTo(x!, 8);
    expect(down).toBeCloseTo(y!, 8);
  });
  it('look elsewhere within a pixel for each picture, on average in the middle', () => {
    const all = Array.from({ length: 16 }, (_, i) => jitter(i));
    expect(all[0]).toEqual([0, 0]);
    expect(new Set(all.map(String)).size).toBe(16);
    for (const way of [0, 1] as const) {
      const mean = all.reduce((sum, at) => sum + at[way], 0) / 16;
      expect(Math.abs(mean)).toBeLessThan(0.05);
      expect(Math.max(...all.map((at) => Math.abs(at[way])))).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('the maps around a lamp', () => {
  /** What `spotOf` in shaders/lamps.ts does. */
  const spotOf = ([x, y, z]: readonly [number, number, number]) => {
    const [a, b, c] = [Math.abs(x), Math.abs(y), Math.abs(z)];
    if (a >= b && a >= c) return { face: x > 0 ? 0 : 1, far: a, u: x > 0 ? z : -z, v: y };
    if (b >= c) return { face: y > 0 ? 2 : 3, far: b, u: y > 0 ? x : -x, v: z };
    return { face: z > 0 ? 4 : 5, far: c, u: z > 0 ? -x : x, v: y };
  };

  it('have everything where the shader looks for it', () => {
    const place = [3, -4, 5] as const;
    const faces = facesFrom(place);
    const [near, far] = [faces[0]!.near, faces[0]!.far];
    const met = new Set<number>();
    for (const way of [
      [7, 1, -2],
      [-7, 2, 3],
      [2, 9, -4],
      [1, -9, 5],
      [-3, 2, 8],
      [4, -1, -6],
    ] as const) {
      const spot = spotOf(way);
      met.add(spot.face);
      const { view, projection } = faces[spot.face]!;
      const all = multiply(projectionFor(projection, whole), view);
      const [x, y, depth] = seen(all, [place[0] + way[0], place[1] + way[1], place[2] + way[2], 1]);
      expect(x).toBeCloseTo(spot.u / (spot.far * 1.02), 6);
      expect(y).toBeCloseTo(spot.v / (spot.far * 1.02), 6);
      expect(depth).toBeCloseTo((near * (far - spot.far)) / (spot.far * (far - near)), 6);
    }
    expect(met.size).toBe(6);
  });
});

describe('large pictures', () => {
  it('are made at once if they fit', () => {
    expect(partsOf(size, 1000, 50)).toEqual([{ part: whole, keep: { x: 0, y: 0, ...size } }]);
  });
  it('are cut into parts that cover every pixel once, with room around them', () => {
    const [largest, margin] = [500, 40];
    const parts = partsOf(size, largest, margin);
    const covered = new Uint8Array(size.width * size.height);
    for (const { part, keep } of parts) {
      expect(Math.max(part.width, part.height)).toBeLessThanOrEqual(largest);
      expect(part.x).toBe(Math.max(0, keep.x - margin));
      expect(part.y + part.height).toBe(Math.min(size.height, keep.y - (keep.y % 420) + 460));
      for (let y = keep.y; y < keep.y + keep.height; y++) {
        for (let x = keep.x; x < keep.x + keep.width; x++) covered[y * size.width + x]!++;
      }
    }
    expect(covered.every((count) => count === 1)).toBe(true);
  });
});

describe('directions', () => {
  it('survive being folded into 32 bits', () => {
    const short = (bits: number) => ((bits << 16) >> 16) / 32767;
    const unfold = (packed: number) => {
      const [u, v] = [short(packed), short(packed >>> 16)];
      const z = 1 - Math.abs(u) - Math.abs(v);
      const t = Math.max(-z, 0);
      const n = [u + (u >= 0 ? -t : t), v + (v >= 0 ? -t : t), z];
      return n.map((one) => one / Math.hypot(...n));
    };
    for (const n of [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [2, -3, 6],
      [-6, 2, -3],
    ]) {
      const [x, y, z] = n.map((one) => one / Math.hypot(...n)) as [number, number, number];
      unfold(foldNormal(x, y, z)).forEach((one, i) => expect(one).toBeCloseTo([x, y, z][i]!, 3));
    }
  });
});

const column = <T extends ArrayBufferView>(data: T): Column<T> & { version: number } => ({
  version: 1,
  read: vi.fn(() => data),
});

function drawable(instances: number, groups: number) {
  const finish = {
    color: [1, 1, 1],
    alpha: 1,
    interior: [0, 0, 0, 0],
    border: [0, 0, 0, 0],
    board: [0, 0, 0, 0],
    offset: [0, 0, 0],
  } as unknown as Finish;
  return {
    kind: 'spheres',
    visible: true,
    count: groups,
    vertices: groups * 6,
    instances,
    groups,
    shape: column(new Float32Array(groups * 4)),
    places: column(new Float32Array(instances * 16)),
    colorPer: 'group',
    colors: column(new Uint32Array(groups)),
    sizes: null,
    marks: null as Column<Uint8Array> | null,
    mark: 0,
    clearness: null,
    indices: null,
    atlas: null,
    finish,
  };
}

function fakeDevice() {
  const writeBuffer = vi.fn();
  const createBuffer = ({ size }: { size: number }) => ({ size, destroy: vi.fn() });
  return { createBuffer, queue: { writeBuffer } };
}

describe('what the graphics card holds', () => {
  beforeAll(() => {
    vi.stubGlobal('GPUBufferUsage', { STORAGE: 1, COPY_DST: 2, UNIFORM: 4, INDEX: 8 });
  });
  const open = () => {
    const device = fakeDevice();
    const store = new Store(device as unknown as GPUDevice, {} as GPUBindGroupLayout);
    const sync = (...all: ReturnType<typeof drawable>[]) =>
      store.sync(all as unknown as Drawable[]);
    return { store, sync, sent: device.queue.writeBuffer };
  };

  it('is sent once, and again only where something changes', () => {
    const { sync, sent } = open();
    const one = drawable(1, 5);
    expect(sync(one)).toEqual({ scene: true, marks: false });
    sent.mockClear();
    expect(sync(one)).toEqual({ scene: false, marks: false });
    expect(sent).not.toHaveBeenCalled();
    one.colors.version++;
    expect(sync(one).scene).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(one.shape.read).toHaveBeenCalledTimes(1);
  });
  it('leaves the picture alone when only a mark changes', () => {
    const { sync } = open();
    const one = drawable(1, 5);
    sync(one);
    one.marks = column(new Uint8Array(5));
    expect(sync(one)).toEqual({ scene: false, marks: true });
    one.marks = null;
    expect(sync(one)).toEqual({ scene: false, marks: true });
  });
  it('waits with what nobody sees', () => {
    const { sync } = open();
    const one = { ...drawable(1, 5), visible: false };
    expect(sync(one).scene).toBe(false);
    expect(one.shape.read).not.toHaveBeenCalled();
    one.visible = true;
    expect(sync(one).scene).toBe(true);
  });
  it('knows what each number in the map for picking stands for', () => {
    const { store, sync } = open();
    const [one, other] = [drawable(2, 5), drawable(3, 4)];
    sync(one, other);
    const meaning = store.meanings();
    expect(meaning(0)).toBeNull();
    expect(meaning(1)).toEqual({ of: one, instance: 0, group: 0 });
    expect(meaning(10)).toEqual({ of: one, instance: 1, group: 4 });
    expect(meaning(11)).toEqual({ of: other, instance: 0, group: 0 });
    expect(meaning(22)).toEqual({ of: other, instance: 2, group: 3 });
    expect(meaning(23)).toBeNull();
    // What was there when the map was made is what counts.
    sync(other);
    expect(meaning(1)?.of).toBe(one);
    expect(store.meanings()(1)?.of).toBe(other);
  });
});

describe('Mol*’s objects', () => {
  const look = ParamDefinition.getDefaultValues(Spheres.Params);
  const spheres = (count: number, x: number) => {
    const builder = SpheresBuilder.create(count);
    for (let i = 0; i < count; i++) builder.add(x, i, 0, i);
    const values = Spheres.Utils.createValuesSimple(builder.getSpheres(), look, Color(0xff0000), 1);
    const state = Spheres.Utils.createRenderableState(look);
    return createRenderObject('spheres', values, state, 1);
  };

  it('are followed as they change', () => {
    const object = spheres(3, 5);
    const one = MolstarDrawable.from(object)!;
    expect([one.kind, one.count, one.instances]).toEqual(['spheres', 3, 1]);
    expect(Array.from(one.shape.read())).toEqual([5, 0, 0, 0, 5, 1, 0, 1, 5, 2, 0, 2]);
    const { version } = one.shape;
    expect(one.shape.version).toBe(version);
    ValueCell.update(object.values.tPositionGroup, object.values.tPositionGroup.ref.value);
    expect(one.shape.version).toBe(version + 1);
  });
  it('say how clear the least clear of them is', () => {
    const { values, ...object } = spheres(3, 0);
    const clear = (alpha: number, transparencyMin = 0) => {
      const now = {
        alpha: ValueCell.create(alpha),
        transparencyMin: ValueCell.create(transparencyMin),
        transparencyAverage: ValueCell.create(transparencyMin),
      };
      const one = { ...object, values: { ...values, ...now } } as typeof object & {
        values: typeof values;
      };
      return MolstarDrawable.from(one)!.leastClear;
    };
    expect(clear(1)).toBe(1);
    expect(clear(0.7)).toBeCloseTo(0.3, 10);
  });
  it('are taken apart where many chains were joined into one', () => {
    const chains = [spheres(3, 0), spheres(2, 9)];
    const joined = createMergedRenderObject(chains);
    const representation = {
      renderObjects: [joined],
      state: { syncManually: false },
      updated: new Subject<number>(),
    } as unknown as Representation.Any;
    const scene = new GpuScene();
    scene.add(representation);
    const drawn = Array.from(scene.drawables());
    expect(drawn.map(({ id }) => id)).toEqual(chains.map(({ id }) => id));
    expect(drawn.map(({ count }) => count)).toEqual([3, 2]);
    // Drawables are kept, so that nothing is sent twice.
    scene.add(representation);
    expect(Array.from(scene.drawables())).toEqual(drawn);
  });
});

describe('a lens', () => {
  const [near, far, lens] = [10, 100, { distance: 40, radius: 2 }];
  // As WebGL has them, with a slope of 1 at the edge of the picture.
  // prettier-ignore
  const perspective = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, -(far + near) / (far - near), -1,
    0, 0, (-2 * far * near) / (far - near), 0,
  ];
  // prettier-ignore
  const flat = [
    1 / 40, 0, 0, 0,
    0, 1 / 40, 0, 0,
    0, 0, -2 / (far - near), 0,
    0, 0, -(far + near) / (far - near), 1,
  ];
  const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const rest = { near, far, fogNear: near, fogFar: far, lens };

  /** Where something at this depth is in the picture, which goes from -1 to 1. */
  const seen = (eye: Eye, depth: number) => {
    const m = multiply(eye.projection, eye.view);
    const at = (row: number) => 5 * m[row]! + 3 * m[4 + row]! - depth * m[8 + row]! + m[12 + row]!;
    return [at(0) / at(3), at(1) / at(3)] as const;
  };

  it.each([
    ['in perspective', { ...rest, view, projection: perspective, orthographic: false }],
    ['without', { ...rest, view, projection: flat, orthographic: true }],
  ])('moves all but what is sharp, %s', (_name, eye) => {
    const moved = throughLens(eye, lens, 1.2, -0.9);
    const shift = (depth: number) => {
      const [[x0, y0], [x1, y1]] = [seen(eye, depth), seen(moved, depth)];
      return Math.hypot(x1 - x0, y1 - y0);
    };
    expect(shift(40)).toBeLessThan(2e-4);
    expect(shift(20)).toBeGreaterThan(0.01);
    expect(shift(80)).toBeGreaterThan(0.01);
    // The blur within a picture is as wide as the opening would make it. The opening here is 1.5.
    const [, speed] = blurOf({ ...eye, lens: { ...lens, radius: 1.5 } }, 1, 1, 1000);
    const scale = eye.orthographic ? 1 / 40 : 1;
    const wide = (depth: number) =>
      (scale * speed * Math.abs(depth - 40)) / (eye.orthographic ? 1 : depth);
    expect(shift(20)).toBeCloseTo(wide(20), 2);
    expect(shift(80)).toBeCloseTo(wide(80), 2);
  });

  it('looks through all of its opening, and never beyond', () => {
    const places = Array.from({ length: 64 }, (_, i) => placeInLens(i, 64));
    expect(places[0]).toEqual({ x: 0, y: 0, rest: 1 });
    for (const { x, y, rest } of places) {
      expect(Math.hypot(x, y) + rest).toBeLessThan(1.2);
      expect(rest).toBeGreaterThan(0.1);
    }
    // They even out, so nothing moves aside in the end.
    const middle = places.reduce((sum, { x, y }) => [sum[0]! + x / 64, sum[1]! + y / 64], [0, 0]);
    expect(Math.hypot(...middle)).toBeLessThan(0.03);
  });
});
