import type { Kind } from '../drawable';
import { ARTS } from './arts';
import { FRAME, LIGHT, THING } from './common';
import { KINDS } from './kinds';
import { LAMPS } from './lamps';

/**
 * What is drawn of each thing: `solid` for what can't be seen through, `clear` for what can,
 * `front` for the nearest of what can, `mark` for what is under the pointer or selected, `id` for
 * finding out what is where, `shadow` for what is in the way of a lamp, `glass` for what is made of
 * that, and `plain` for signs like the axes, which have a colour and nothing else.
 */
export type Pass = 'solid' | 'clear' | 'front' | 'mark' | 'id' | 'shadow' | 'glass' | 'plain';

const VERTEX = /* wgsl */ `
@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  return corner(v, i);
}
`;

const PULLED = /* wgsl */ `
@vertex fn vertexPulled(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  return pulled(v, i);
}
`;

/** Folds a direction into two numbers. */
const FOLD = /* wgsl */ `
fn fold(n: vec3f) -> vec2f {
  let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
  let q = (1 - abs(p.yx)) * select(vec2f(-1), vec2f(1), p >= vec2f(0));
  return select(q, p, n.z >= 0);
}

fn inkOf(color: vec3f, inside: bool) -> vec3f {
  // Out of focus, the grey of what is cut open would only look like dirt.
  return select(color, mix(color, thing.interior.rgb, thing.interior.a), inside && frame.lens.x == 0);
}
`;

function solid(ownDepth: boolean): string {
  return /* wgsl */ `${FOLD}
struct Solid {
  @location(0) color: vec4f,
  @location(1) normal: vec2f,
  ${ownDepth ? '@builtin(frag_depth) depth: f32,' : ''}
}
@fragment fn solid(in: Varyings, @builtin(front_facing) front: bool) -> Solid {
  if (in.alpha < 0.999) { discard; }
  let hit = look(in, front);
  // How it is lit shares a number: gloss below a half, the same in steps above, 1 for no light and
  // a little less for a light of its own.
  var finish = select(select(0.0, 0.5, has(CEL)) + 0.45 * thing.finish.x, 1.0, has(UNLIT));
  if (glows(in.instance, groupOf(in))) { finish = 0.965; }
  var out: Solid;
  out.color = vec4f(inkOf(in.color, hit.inside), finish);
  out.normal = fold(hit.normal);
  ${ownDepth ? 'out.depth = depthOf(hit.position);' : ''}
  return out;
}`;
}

/** Weighted blending, which needs no sorting: what is nearer counts for more. */
function clear(ownDepth: boolean): string {
  return /* wgsl */ `${LIGHT}${LAMPS(2)}${ARTS}
struct Clear {
  @location(0) sum: vec4f,
  @location(1) hidden: f32,
  ${ownDepth ? '@builtin(frag_depth) depth: f32,' : ''}
}
@fragment fn clear(in: Varyings, @builtin(front_facing) front: bool) -> Clear {
  if (in.alpha >= 0.999 || in.alpha < 0.004) { discard; }
  let hit = look(in, front);
  if (hit.inside) { discard; }
  let toEye = select(-normalize(hit.position), vec3f(0, 0, 1), frame.orthographic > 0);
  let kind = select(select(0u, 1u, has(CEL)), 2u, has(UNLIT));
  var color = lit(in.color, hit.normal, toEye, thing.finish.x, kind, 1);
  var alpha = in.alpha * (1 - fogAt(hit.position.z));
  if (kind != 2) {
    if (frame.art == NEON) {
      color = vivid(in.color);
      alpha *= 0.03 + 0.97 * rimOf(hit.normal, toEye);
    }
    if (frame.art == PAINTING) { color = wash(in.color, hit.normal, toEye, hit.position, 1); }
  }
  if (lamps.count > 0) {
    if (glows(in.instance, groupOf(in))) { color = shining(in.color, hit.normal, toEye); }
    else if (kind != 2) { color = lampLit(color, in.color, hit.position, hit.normal, true, 1, in.position.xy); }
  }
  let depth = ${ownDepth ? 'depthOf(hit.position)' : 'in.position.z'};
  let weight = alpha * clamp(depth * depth, 0.01, 1);
  var out: Clear;
  out.sum = vec4f(color * alpha, alpha) * weight;
  out.hidden = alpha;
  ${ownDepth ? 'out.depth = depth;' : ''}
  return out;
}`;
}

/** The nearest of what can be seen through: how opaque it is, and which way it faces. */
function front(ownDepth: boolean): string {
  return /* wgsl */ `${FOLD}
@group(2) @binding(0) var solidDepth: texture_depth_2d;
struct Front {
  @location(0) alpha: f32,
  @location(1) normal: vec2f,
  ${ownDepth ? '@builtin(frag_depth) depth: f32,' : ''}
}
@fragment fn front(in: Varyings, @builtin(front_facing) facing: bool) -> Front {
  if (in.alpha >= 0.999 || in.alpha < 0.004) { discard; }
  let hit = look(in, facing);
  if (hit.inside) { discard; }
  let depth = ${ownDepth ? 'depthOf(hit.position)' : 'in.position.z'};
  if (depth <= textureLoad(solidDepth, vec2i(in.position.xy), 0)) { discard; }
  var out: Front;
  out.alpha = in.alpha;
  out.normal = fold(hit.normal);
  ${ownDepth ? 'out.depth = depth;' : ''}
  return out;
}`;
}

/** Red and green for what is pointed at and what is selected; blue and alpha if it is hidden. */
function mark(ownDepth: boolean): string {
  return /* wgsl */ `
@group(2) @binding(0) var solidDepth: texture_depth_2d;
struct Mark {
  @location(0) mask: vec4f,
  ${ownDepth ? '@builtin(frag_depth) depth: f32,' : ''}
}
@fragment fn mark(in: Varyings, @builtin(front_facing) front: bool) -> Mark {
  let mark = markOf(in.instance, groupOf(in));
  if (mark == 0 || in.alpha < 0.004) { discard; }
  let hit = look(in, front);
  // The picture below was taken a fraction of a pixel to the side, so be generous.
  let pixel = vec2i(in.position.xy);
  let last = vec2i(textureDimensions(solidDepth)) - 1;
  var farthest = 1.0;
  for (var i = 0; i < 5; i++) {
    let beside = vec2i(vec2f(cos(f32(i) * PI2 / 4), sin(f32(i) * PI2 / 4)) * select(1.5, 0.0, i == 4));
    farthest = min(farthest, textureLoad(solidDepth, clamp(pixel + beside, vec2i(0), last), 0));
  }
  let behind = farthest > 0 && zAt(farthest) - hit.position.z > 0.15 + 2 * pixelAt(hit.position.z);
  let shown = 1 - fogAt(hit.position.z);
  let mask = vec2f(f32(mark & 1), f32(mark == 2)) * shown;
  var out: Mark;
  out.mask = select(vec4f(mask, 0, 0), vec4f(0, 0, mask), behind);
  ${ownDepth ? 'out.depth = depthOf(hit.position);' : ''}
  return out;
}
const PI2 = 6.2831853;`;
}

function id(ownDepth: boolean): string {
  return /* wgsl */ `
struct Id {
  @location(0) id: vec2u,
  ${ownDepth ? '@builtin(frag_depth) depth: f32,' : ''}
}
@fragment fn id(in: Varyings, @builtin(front_facing) front: bool) -> Id {
  let hit = look(in, front);
  // What can hardly be seen lets the pointer through.
  if (in.alpha < 0.5 || in.alpha * (1 - fogAt(hit.position.z)) < 0.1) { discard; }
  let depth = ${ownDepth ? 'depthOf(hit.position)' : 'in.position.z'};
  var out: Id;
  out.id = vec2u(thing.more.x + in.instance * thing.ways.z + groupOf(in) + 1, bitcast<u32>(depth));
  ${ownDepth ? 'out.depth = depth;' : ''}
  return out;
}`;
}

/** Only depths. Lamps and what is very clear cast no shadow, and a surface does from both sides. */
function shadow(ownDepth: boolean): string {
  const test = /* wgsl */ `
  if (in.alpha < 0.6 || glows(in.instance, groupOf(in))) { discard; }
  let hit = look(in, true);`;
  return ownDepth
    ? /* wgsl */ `@fragment fn shadow(in: Varyings) -> @builtin(frag_depth) f32 {${test}
  return depthOf(hit.position);
}`
    : /* wgsl */ `@fragment fn shadow(in: Varyings) {${test}
}`;
}

/** Each layer takes away light, bends it and reflects some, which adds up in any order. */
const glass = () => /* wgsl */ `${LIGHT}${LAMPS(2)}${ARTS}
@group(3) @binding(0) var nearest: texture_depth_2d;
struct Glass {
  @location(0) shine: vec4f,
  @location(1) tint: vec4f,
  @location(2) bend: vec2f,
}
@fragment fn glass(in: Varyings) -> Glass {
  if (in.alpha < 0.004) { discard; }
  let hit = look(in, true);
  let toEye = select(-normalize(hit.position), vec3f(0, 0, 1), frame.orthographic > 0);
  let facing = dot(hit.normal, toEye);
  let outside = facing > 0;
  let normal = select(-hit.normal, hit.normal, outside);
  let turned = 1 - abs(facing);
  let shown = 1 - fogAt(hit.position.z);
  // The layer in front is what gives it its shape. Those behind it only shimmer through.
  let first = textureLoad(nearest, vec2i(in.position.xy), 0);
  let ahead = select(0.0, zAt(first) - hit.position.z, first > 0);
  let counts = mix(1.0, 0.24, smoothstep(0.15, 1.2, ahead));
  let ink = vivid(in.color);
  // The way through is longer where it is seen from the side.
  let thick = in.alpha * shown * counts * (0.45 + 1.1 * turned * turned);
  let fresnel = 0.09 + 0.91 * pow(turned, 4);
  var light = room(reflect(-toEye, normal)) * fresnel * select(0.35, 1.0, outside);
  let half = normalize(frame.light.xyz + toEye);
  light += vec3f(1) * pow(max(dot(normal, half), 0), 160) * select(0.15, 1.1, outside);
  // A little light stays inside and takes on the colour.
  light += ink * (0.13 + 0.75 * turned * turned);
  if (lamps.count > 0) { light += 0.55 * lampLit(vec3f(0), in.color, hit.position, normal, true, 1, in.position.xy); }
  var out: Glass;
  out.shine = vec4f(light * counts * shown * mix(0.4, 1.0, in.alpha), shown);
  out.tint = vec4f(pow(mix(ink, vec3f(1), 0.25), vec3f(thick)), 1);
  out.bend = normal.xy * turned * shown * counts;
  return out;
}`;

const plain = () => /* wgsl */ `
@fragment fn plain(in: Varyings) -> @location(0) vec4f { return vec4f(in.color, 1) * in.alpha; }`;

const PASSES: Record<Pass, (ownDepth: boolean) => string> = {
  solid,
  clear,
  front,
  mark,
  id,
  shadow,
  glass,
  plain,
};

export function codeFor(kind: Exclude<Kind, 'text'>, pass: Pass): string {
  const { code, ownDepth } = KINDS[kind];
  const vertex = VERTEX + (kind === 'mesh' ? PULLED : '');
  return FRAME + THING + code + vertex + PASSES[pass](ownDepth);
}

/** Letters come from a picture of the distance to their edges, so that they are sharp at any size. */
export const TEXT = /* wgsl */ `${FRAME}${THING}${KINDS.text.code}${VERTEX}
@fragment fn write(in: Varyings) -> @location(0) vec4f {
  let far = textureSample(letters, smoothly, in.letter).r;
  let soft = max(fwidth(far) * 0.7, 1e-4);
  var color = in.color;
  var alpha: f32;
  if (in.letter.x > 1) {
    color = thing.board.rgb;
    alpha = thing.board.a;
  } else {
    let edge = 0.5 - min(thing.border.a, 0.49);
    alpha = smoothstep(edge - soft, edge + soft, far);
    if (thing.border.a > 0) { color = mix(thing.border.rgb, color, smoothstep(0.5 - soft, 0.5 + soft, far)); }
  }
  alpha *= in.alpha * (1 - fogAt(in.at.z));
  if (alpha < 0.02) { discard; }
  return vec4f(color * alpha, alpha);
}
`;
