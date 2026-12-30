import type { Kind } from '../drawable';

/**
 * How to draw each kind. A kind says where its corners go (`corner`) and what a pixel of it looks
 * like (`look`). The passes in `passes.ts` are the same for all.
 */
export interface KindCode {
  /** `Varyings`, `corner` and `look`. */
  readonly code: string;
  /** Whether `look` finds a depth of its own, which is slower. */
  readonly ownDepth: boolean;
}

const HIT = /* wgsl */ `
struct Hit {
  // Seen from the camera.
  position: vec3f,
  normal: vec3f,
  inside: bool,
}

struct Ray { origin: vec3f, along: vec3f }

// From the camera through a point.
fn rayTo(point: vec3f) -> Ray {
  if (frame.orthographic > 0) { return Ray(vec3f(point.xy, 0), vec3f(0, 0, -1)); }
  return Ray(vec3f(0), normalize(point));
}

// Where a ray enters what the near plane cuts through. Thinner things lie a little deeper, so that
// a stick doesn't flicker against the ball around its end.
fn cutBy(ray: Ray, radius: f32) -> Hit {
  let deep = frame.near + 1e-3 / radius;
  let position = ray.origin + (deep + ray.origin.z) / -ray.along.z * ray.along;
  return Hit(position, -ray.along, true);
}

const NOWHERE = vec4f(0, 0, 2, 1);
`;

const GROUP = /* wgsl */ `
fn groupOf(in: Varyings) -> u32 { return in.group; }
`;

const spheres = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) group: u32,
  @location(4) at: vec3f,
  @location(5) @interpolate(flat) ball: vec4f,
}

const QUAD = array(vec2f(-1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1));

fn corner(vertex: u32, instance: u32) -> Varyings {
  let word = vertex / 6 * 4;
  var out: Varyings;
  out.instance = instance;
  out.group = u32(shape[word + 3]);
  out.color = colorOf(instance, out.group, 0);
  out.alpha = alphaOf(instance, out.group);
  let center = placed(instance, word);
  let radius = sizeOf(instance, out.group);
  out.ball = vec4f(center, radius);
  out.position = NOWHERE;
  let nearest = -center.z - radius;
  if (nearest > frame.far || nearest + 2 * radius < frame.near || radius <= 0) { return out; }
  let q = QUAD[vertex % 6];
  var at: vec3f;
  if (frame.orthographic > 0) {
    at = center + vec3f(q * radius, 0);
  } else if (nearest < 0.1 * frame.near) {
    // The camera is inside or right next to it: look at every pixel.
    at = vec3f(q.x / frame.projection[0][0], q.y / frame.projection[1][1], -1) * -center.z * 1.5;
  } else {
    // Just as wide as the ball looks from here.
    let distance = length(center);
    let ahead = center / distance;
    let right = normalize(cross(ahead, vec3f(0, 1, 0.001)));
    let up = cross(right, ahead);
    let wide = radius * distance / sqrt(distance * distance - radius * radius);
    at = center + (q.x * right + q.y * up) * wide;
  }
  out.at = at;
  let clip = frame.projection * vec4f(at, 1);
  // Each pixel has a depth of its own, so the flat square mustn't be cut off.
  out.position = vec4f(clip.xy, 0.5 * clip.w, clip.w);
  return out;
}

fn look(in: Varyings, front: bool) -> Hit {
  let ray = rayTo(in.at);
  let toCenter = in.ball.xyz - ray.origin;
  let along = dot(toCenter, ray.along);
  let beside = toCenter - along * ray.along;
  let h = in.ball.w * in.ball.w - dot(beside, beside);
  if (h < 0) { discard; }
  let half = sqrt(h);
  var position = ray.origin + (along - half) * ray.along;
  let inside = -position.z < frame.near;
  if (inside) { position = ray.origin + (along + half) * ray.along; }
  if (-position.z < frame.near || -position.z > frame.far) { discard; }
  if (inside && has(SOLID)) { return cutBy(ray, in.ball.w); }
  let normal = (position - in.ball.xyz) / in.ball.w;
  return Hit(position, select(normal, -normal, inside), inside);
}
`;

const cylinders = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) group: u32,
  @location(4) at: vec3f,
  @location(5) @interpolate(flat) start: vec4f,
  @location(6) @interpolate(flat) end: vec4f,
}

// The side that faces the camera, and the end that is nearer to it.
const HULL = array(vec3f(-1, 1, -1), vec3f(-1, -1, -1), vec3f(1, 1, -1), vec3f(1, 1, 1), vec3f(1, -1, -1), vec3f(1, -1, 1));
const HULL_CORNERS = array(0, 1, 2, 1, 4, 2, 2, 4, 3, 4, 5, 3);

fn corner(vertex: u32, instance: u32) -> Varyings {
  let word = vertex / 12 * 10;
  var out: Varyings;
  out.instance = instance;
  out.group = u32(shape[word + 6]);
  out.alpha = alphaOf(instance, out.group);
  let start = placed(instance, word);
  let end = placed(instance, word + 3);
  let radius = sizeOf(instance, out.group) * shape[word + 7];
  out.start = vec4f(start, radius);
  out.end = vec4f(end, shape[word + 8]);
  out.position = NOWHERE;
  if (min(start.z, end.z) - radius > -frame.near || max(start.z, end.z) + radius < -frame.far) { return out; }

  let middle = (start + end) / 2;
  let toEye = select(-normalize(middle), vec3f(0, 0, 1), frame.orthographic > 0);
  var way = end - start;
  let h = HULL[HULL_CORNERS[vertex % 12]];
  var last = h.x > 0;
  if (dot(toEye, way) < 0) { way = -way; last = !last; }
  var left = cross(toEye, way);
  // Seen exactly from the end, any direction will do.
  if (dot(left, left) < 1e-8) { left = cross(vec3f(0.6, 0.8, 0), way); }
  left = normalize(left) * radius;
  let up = normalize(cross(left, way)) * radius;
  out.at = middle + h.x * way / 2 + h.y * left + h.z * up;
  let clip = frame.projection * vec4f(out.at, 1);
  out.position = vec4f(clip.xy, 0.5 * clip.w, clip.w);
  // The hull would turn inside out behind the camera.
  if (frame.orthographic == 0 && -out.at.z < 0.05 * frame.near) {
    let nearby = vec3f(out.at.xy, -0.05 * frame.near);
    let pulled = frame.projection * vec4f(nearby, 1);
    out.at = nearby;
    out.position = vec4f(pulled.xy, 0.5 * pulled.w, pulled.w);
  }

  out.color = colorOf(instance, out.group, 0);
  let mixing = shape[word + 9];
  if (has(TWO_COLORS)) {
    let index = entry(thing.ways.x, instance, out.group, 0) * 2;
    if (mixing <= 1) {
      out.color = mix(rgb(colors[index]), rgb(colors[index + 1]), mixing);
    } else if (mixing == 3) {
      out.color = mix(rgb(colors[index]), rgb(colors[index + 1]), select(-0.25, 0.75, last));
    }
  }
  return out;
}

fn look(in: Varyings, front: bool) -> Hit {
  let ray = rayTo(in.at);
  let radius = in.start.w;
  let way = in.end.xyz - in.start.xyz;
  let away = ray.origin - in.start.xyz;
  let ww = dot(way, way);
  let wr = dot(way, ray.along);
  let wa = dot(way, away);
  // Never quite 0, for looking along it.
  let k2 = max(ww - wr * wr, 1e-9 * ww);
  let k1 = ww * dot(away, ray.along) - wa * wr;
  let k0 = ww * dot(away, away) - wa * wa - radius * radius * ww;
  let h2 = k1 * k1 - k2 * k0;
  if (h2 < 0) { discard; }
  let h = sqrt(h2);
  let caps = u32(in.end.w + 0.5);

  // The side, then the ends, then the side from within.
  var t = (-k1 - h) / k2;
  var y = wa + t * wr;
  if (y > 0 && y < ww) {
    let position = ray.origin + t * ray.along;
    if (-position.z >= frame.near && -position.z <= frame.far) {
      return Hit(position, (away + t * ray.along - way * y / ww) / radius, false);
    }
  } else if ((y <= 0 && (caps & 1) != 0) || (y >= ww && (caps & 2) != 0)) {
    let bottom = y <= 0;
    t = (select(ww, 0, bottom) - wa) / wr;
    let position = ray.origin + t * ray.along;
    if (abs(k1 + k2 * t) < h && -position.z >= frame.near && -position.z <= frame.far) {
      return Hit(position, normalize(select(way, -way, bottom)), false);
    }
  }
  if (has(SOLID)) {
    let cut = cutBy(ray, radius);
    let off = cut.position - in.start.xyz;
    let up = dot(off, way);
    let aside = off - way * up / ww;
    if (up > 0 && up < ww && dot(aside, aside) < radius * radius) { return cut; }
  }
  t = (-k1 + h) / k2;
  y = wa + t * wr;
  let position = ray.origin + t * ray.along;
  if (y <= 0 || y >= ww || -position.z < frame.near || -position.z > frame.far) { discard; }
  return Hit(position, -(away + t * ray.along - way * y / ww) / radius, true);
}
`;

const mesh = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) groups: vec3u,
  @location(4) nearness: vec3f,
  @location(5) at: vec3f,
  @location(6) normal: vec3f,
}

fn unfold(packed: u32) -> vec3f {
  let e = unpack2x16snorm(packed);
  var n = vec3f(e, 1 - abs(e.x) - abs(e.y));
  let t = max(-n.z, 0);
  n.x += select(t, -t, n.x >= 0);
  n.y += select(t, -t, n.y >= 0);
  return normalize(n);
}

fn vertexAt(vertex: u32, instance: u32) -> Varyings {
  let word = vertex * 5;
  var out: Varyings;
  let group = u32(shape[word + 3]);
  out.instance = instance;
  out.groups = vec3u(group);
  out.nearness = vec3f(1, 0, 0);
  out.color = colorOf(instance, group, vertex);
  out.alpha = alphaOf(instance, group);
  out.at = placed(instance, word);
  let turned = frame.view * (places[instance] * vec4f(unfold(bitcast<u32>(shape[word + 4])), 0));
  out.normal = turned.xyz;
  out.position = frame.projection * vec4f(out.at, 1);
  return out;
}

fn corner(vertex: u32, instance: u32) -> Varyings { return vertexAt(vertex, instance); }

// For triangles with corners of different groups: each pixel belongs to the nearest corner.
fn pulled(vertex: u32, instance: u32) -> Varyings {
  var out = vertexAt(corners[vertex], instance);
  let first = vertex / 3 * 3;
  for (var i = 0u; i < 3; i++) { out.groups[i] = u32(shape[corners[first + i] * 5 + 3]); }
  out.nearness = vec3f(0);
  out.nearness[vertex % 3] = 1;
  return out;
}

fn groupOf(in: Varyings) -> u32 {
  let n = in.nearness;
  return in.groups[select(select(2u, 1u, n.y >= n.z), 0u, n.x >= n.y && n.x >= n.z)];
}

fn look(in: Varyings, front: bool) -> Hit {
  if (!front && !has(TWO_SIDED)) { discard; }
  var normal = normalize(in.normal);
  if (has(FLAT)) { normal = normalize(cross(dpdy(in.at), dpdx(in.at))); }
  else if (!front) { normal = -normal; }
  if (has(FLIPPED)) { normal = -normal; }
  return Hit(in.at, normal, !front);
}
`;

const lines = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) group: u32,
  @location(4) at: vec3f,
}

const ENDS = array(vec2f(-1, 0), vec2f(1, 0), vec2f(-1, 1), vec2f(1, 0), vec2f(1, 1), vec2f(-1, 1));

fn corner(vertex: u32, instance: u32) -> Varyings {
  let word = vertex / 6 * 7;
  var out: Varyings;
  out.instance = instance;
  out.group = u32(shape[word + 6]);
  out.color = colorOf(instance, out.group, 0);
  out.alpha = alphaOf(instance, out.group);
  out.position = NOWHERE;
  var start = placed(instance, word);
  var end = placed(instance, word + 3);
  if (frame.orthographic == 0) {
    // Directions on the screen make no sense for ends behind the camera.
    let limit = -0.5 * frame.near;
    if (start.z > limit && end.z > limit) { return out; }
    if (start.z > limit) { start = mix(end, start, (limit - end.z) / (start.z - end.z)); }
    if (end.z > limit) { end = mix(start, end, (limit - start.z) / (end.z - start.z)); }
  }
  let a = frame.projection * vec4f(start, 1);
  let b = frame.projection * vec4f(end, 1);
  let way = (b.xy / b.w - a.xy / a.w) * frame.size;
  let long = max(length(way), 1e-6);
  let e = ENDS[vertex % 6];
  var width = sizeOf(instance, out.group) * frame.density;
  if (has(SHRINKS)) { width *= frame.size.y / 2 / -start.z * 5; }
  let side = vec2f(way.y, -way.x) / long * e.x * max(width, 1) / frame.size;
  let clip = select(a, b, e.y > 0);
  out.at = select(start, end, e.y > 0);
  out.position = vec4f(clip.xy + side * clip.w, clip.zw);
  return out;
}

fn look(in: Varyings, front: bool) -> Hit { return Hit(in.at, vec3f(0, 0, 1), false); }
`;

const points = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) group: u32,
  @location(4) at: vec3f,
  @location(5) spot: vec2f,
}

const QUAD = array(vec2f(-1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1));

fn corner(vertex: u32, instance: u32) -> Varyings {
  let word = vertex / 6 * 4;
  var out: Varyings;
  out.instance = instance;
  out.group = u32(shape[word + 3]);
  out.color = colorOf(instance, out.group, 0);
  out.alpha = alphaOf(instance, out.group);
  out.at = placed(instance, word);
  out.spot = QUAD[vertex % 6];
  var width = sizeOf(instance, out.group) * frame.density;
  if (has(SHRINKS)) { width *= frame.size.y / 2 / -out.at.z * 5; }
  let clip = frame.projection * vec4f(out.at, 1);
  out.position = vec4f(clip.xy + out.spot * max(width, 1) / frame.size * clip.w, clip.zw);
  return out;
}

fn look(in: Varyings, front: bool) -> Hit {
  if (has(ROUND) && dot(in.spot, in.spot) > 1) { discard; }
  return Hit(in.at, vec3f(0, 0, 1), false);
}
`;

const text = /* wgsl */ `
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
  @location(1) alpha: f32,
  @location(2) @interpolate(flat) instance: u32,
  @location(3) @interpolate(flat) group: u32,
  @location(4) at: vec3f,
  @location(5) letter: vec2f,
}
@group(2) @binding(0) var letters: texture_2d<f32>;
@group(2) @binding(1) var smoothly: sampler;

fn corner(vertex: u32, instance: u32) -> Varyings {
  let word = vertex * 9;
  var out: Varyings;
  out.instance = instance;
  out.group = u32(shape[word + 6]);
  out.color = colorOf(instance, out.group, 0);
  out.alpha = alphaOf(instance, out.group);
  let rows = f32(textureDimensions(letters).y);
  out.letter = vec2f(shape[word + 7], shape[word + 8] * thing.finish.z / rows);
  let size = sizeOf(instance, out.group);
  var center = placed(instance, word);
  var forward = thing.offset.z + shape[word + 5] * 0.95;
  // What is behind the letters is a little further away.
  if (out.letter.x > 1) { forward -= 0.001 * abs(center.z); }
  center += select(normalize(-center), vec3f(0, 0, 1), frame.orthographic > 0) * forward;
  out.at = center;
  var clip = frame.projection * vec4f(center, 1);
  let aside = vec2f(shape[word + 3], shape[word + 4]) * size + thing.offset.xy;
  clip.x += frame.projection[0][0] * aside.x;
  clip.y += frame.projection[1][1] * aside.y;
  out.position = clip;
  return out;
}
`;

export const KINDS: Record<Kind, KindCode> = {
  spheres: { code: HIT + GROUP + spheres, ownDepth: true },
  cylinders: { code: HIT + GROUP + cylinders, ownDepth: true },
  mesh: { code: HIT + mesh, ownDepth: false },
  lines: { code: HIT + GROUP + lines, ownDepth: false },
  points: { code: HIT + GROUP + points, ownDepth: false },
  text: { code: HIT + GROUP + text, ownDepth: false },
};
