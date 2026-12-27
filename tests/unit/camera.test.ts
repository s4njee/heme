import { loadFixture, selectIn } from './load-fixture'; // first: it loads Mol*'s modules in an order that works
import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { Viewport } from 'molstar/lib/mol-canvas3d/camera/util';
import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../src/engine/molstar/render/camera';
import { positionsOf, principalView } from '../../src/engine/molstar/structure/geometry';

/** A real camera, 100 Å from a scene of 40 Å, without anything that draws. */
function setup() {
  const camera = new Camera({}, Viewport.create(0, 0, 800, 800));
  camera.setState({
    mode: 'perspective',
    fov: Math.PI / 4,
    position: Vec3.create(0, 0, 100),
    target: Vec3.create(0, 0, 0),
    up: Vec3.create(0, 1, 0),
    radius: 40,
    radiusMax: 40,
  });
  camera.update();
  const canvas = {
    camera,
    boundingSphere: { radius: 40 },
    reprCount: { subscribe: () => ({ unsubscribe: () => {} }) },
    boundingSphereVisible: { center: Vec3.create(0, 0, 0), radius: 40 },
    // The real one does this in the next frame.
    requestCameraReset: ({ snapshot }: { snapshot: (scene: object) => object }) =>
      frames.push(snapshot),
    requestDraw: () => {},
    setProps: () => {},
  };
  const scene = {
    boundingSphere: { center: Vec3.create(0, 0, 0), radius: 40 },
    boundingSphereVisible: { center: Vec3.create(0, 0, 0), radius: 40 },
  };
  const frames: ((scene: object) => object)[] = [];
  const rig = new CameraRig(canvas as unknown as Canvas3D, () => {});
  const frame = () => {
    for (const snapshot of frames.splice(0)) camera.setState(snapshot(scene));
    camera.update();
  };
  return { rig, camera, scene, frame };
}

const near = (actual: Vec3, expected: [number, number, number]) => {
  for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo(expected[i]!, 6);
};

describe('CameraRig', () => {
  it('moves without the help of the next frame, in which Mol* drops moves of an empty scene', () => {
    const { rig, camera } = setup();
    rig.zoom({ center: Vec3.create(10, 0, 0), radius: 60 }, 0);
    near(camera.state.target, [10, 0, 0]);
    expect(camera.state.radius).toBe(60);
    rig.turn('y', 90, 350);
    expect(camera.transition.inTransition).toBe(true);
    near(camera.transition.target.target as Vec3, [10, 0, 0]);
  });

  it('turns the scene by the right-hand rule, so the camera goes the other way', () => {
    const { rig } = setup();
    rig.turn('y', 90, 0);
    // What was on the right is now away from the viewer.
    near(rig.pose().position, [-100, 0, 0]);
    near(rig.pose().up, [0, 1, 0]);
  });

  it('starts each move where the last one ends, before any frame is drawn', () => {
    const { rig } = setup();
    rig.turn('y', 90, 350);
    rig.turn('x', 30, 350);
    rig.move('x', 5, 350);
    rig.move('x', -5, 350);
    rig.turn('x', -30, 350);
    rig.turn('y', -90, 350);
    near(rig.pose().position, [0, 0, 100]);
    near(rig.pose().target, [0, 0, 0]);
  });

  it('moves the scene, not the camera', () => {
    const { rig } = setup();
    rig.move('x', 10, 0);
    near(rig.pose().target, [-10, 0, 0]);
    rig.move('z', 10, 0);
    near(rig.pose().position, [-10, 0, 90]);
    near(rig.pose().target, [-10, 0, 0]);
    rig.move('z', 500, 0); // that would be behind the scene
    near(rig.pose().position, [-10, 0, 90]);
  });

  it('cuts nothing away when the scene grows, or has been empty', () => {
    const { rig, camera, scene, frame } = setup();
    rig.showAll({ center: Vec3.create(0, 0, 0), radius: 40 }, 0);
    frame();
    const depth = () => {
      const { position, target } = camera.state;
      return Vec3.distance(position, target) - camera.near;
    };
    scene.boundingSphereVisible.radius = 5;
    expect(depth()).toBeCloseTo(5);
    scene.boundingSphereVisible.radius = 0;
    expect(depth()).toBeCloseTo(5);
    scene.boundingSphereVisible.radius = 60;
    expect(depth()).toBeCloseTo(60);
  });

  it('keeps the size of things when the lens changes', () => {
    const { rig } = setup();
    const size = (degrees: number) =>
      1 /
      (Vec3.distance(rig.pose().position, rig.pose().target) * Math.tan((degrees * Math.PI) / 360));
    const before = size(45);
    rig.setLens('perspective', 20);
    expect(size(20)).toBeCloseTo(before, 6);
    rig.setLens('orthographic', 70);
    expect(size(70)).toBeCloseTo(before, 6);
  });

  it('cuts on each side of the target separately', () => {
    const { rig, camera, frame } = setup();
    expect([camera.near, camera.far]).toEqual([60, 140]);
    rig.setClipping({ near: 5 });
    expect([camera.near, camera.far]).toEqual([95, 140]);
    rig.setClipping({ far: -2 });
    expect([camera.near, camera.far]).toEqual([95, 98]);
    // They never pass each other.
    rig.setClipping({ near: -30 });
    expect(rig.clipping()).toMatchObject({ near: 3, far: -2 });
    // Turning keeps the cut; looking at something else removes it.
    rig.turn('y', 20, 0);
    frame();
    expect(rig.clipping().far).toBe(-2);
    rig.zoom({ center: Vec3.create(5, 0, 0), radius: 10 }, 0);
    frame();
    expect(rig.clipping()).toMatchObject({ near: 10, far: 10 });
    rig.showAll({ center: Vec3.create(0, 0, 0), radius: 30 }, 0);
    frame();
    expect(rig.clipping()).toMatchObject({ near: 40, far: 40 });
  });
});

describe('principalView', () => {
  const now = {
    position: Vec3.create(0, 0, 10),
    target: Vec3.create(0, 0, 0),
    up: Vec3.create(0, 1, 0),
  };

  it('puts the longest side across and looks along the shortest', async () => {
    const dna = await loadFixture('1bna');
    const positions = positionsOf([selectIn(dna, 'polymer')]);
    const view = principalView(positions, now)!;
    const across = Vec3.cross(Vec3(), view.up, view.back);
    const spread = (axis: Vec3) => {
      const along: number[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        along.push(Vec3.dot(Vec3.fromArray(Vec3(), positions, i), axis));
      }
      return Math.max(...along) - Math.min(...along);
    };
    expect(spread(across)).toBeGreaterThan(1.5 * spread(view.up));
    expect(Vec3.dot(view.back, now.position)).toBeGreaterThanOrEqual(0);
    expect(Vec3.dot(view.up, view.back)).toBeCloseTo(0, 5);
  });

  it('leaves the view alone when there is no shape to go by', () => {
    expect(principalView([1, 2, 3], now)).toBeUndefined();
    expect(principalView([0, 0, 0, 1, 0, 0, 2, 0, 0], now)).toBeUndefined();
  });
});
