/**
 * Lamps are places in the scene that light what is around them. Each has a map of what is in its
 * way: six pictures of depths, taken from the lamp in all directions.
 */
export const LAMPS = (group: number) => /* wgsl */ `
struct Lamps {
  // Red, green and blue, and how bright.
  color: vec4f,
  // How many, how wide one is, and where its maps begin and end.
  count: f32,
  size: f32,
  near: f32,
  far: f32,
  places: array<vec4f, 8>,
}
@group(${group}) @binding(0) var<uniform> lamps: Lamps;
@group(${group}) @binding(1) var blockers: texture_depth_2d_array;
@group(${group}) @binding(2) var nearer: sampler_comparison;

// As in \`faces\` in lamps.ts.
const WIDER = 1.02;

struct Spot { uv: vec2f, face: i32, depth: f32 }

// Where the map has what lies this way from the lamp, turned as the scene is.
fn spotOf(way: vec3f) -> Spot {
  let a = abs(way);
  var face = 0;
  var far = a.x;
  var beside: vec2f;
  if (a.x >= a.y && a.x >= a.z) {
    face = select(1, 0, way.x > 0);
    beside = vec2f(select(-way.z, way.z, way.x > 0), way.y);
  } else if (a.y >= a.z) {
    face = select(3, 2, way.y > 0);
    far = a.y;
    beside = vec2f(select(-way.x, way.x, way.y > 0), way.z);
  } else {
    face = select(5, 4, way.z > 0);
    far = a.z;
    beside = vec2f(select(way.x, -way.x, way.z > 0), way.y);
  }
  let uv = beside / (far * WIDER) * vec2f(0.5, -0.5) + 0.5;
  let depth = lamps.near * (lamps.far - far) / (far * (lamps.far - lamps.near));
  return Spot(uv, face, depth);
}

fn grain(pixel: vec2f) -> f32 {
  let p = pixel + 5.588238 * frame.turn;
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

// How much of the lamp can be seen from the end of \`way\`. Shadows get softer further from what
// casts them, since a lamp has a size.
fn seen(lamp: i32, way: vec3f, pixel: vec2f) -> f32 {
  let far = length(way);
  let ahead = way / far;
  let side = normalize(cross(ahead, select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(ahead.y) > 0.9)));
  let other = cross(ahead, side);
  let start = grain(pixel);
  let turned = 6.2831853 * fract(start * 7.13 + 0.61803 * frame.turn);
  let rows = vec2f(textureDimensions(blockers));

  var blocked = 0.0;
  var found = 0.0;
  for (var i = 0; i < 6; i++) {
    let r = sqrt((f32(i) + start) / 6) * lamps.size * 0.5;
    let angle = turned + f32(i) * 2.3999632;
    let spot = spotOf(way + (cos(angle) * side + sin(angle) * other) * r);
    let d = textureLoad(blockers, vec2i(spot.uv * rows), lamp * 6 + spot.face, 0);
    if (d > spot.depth) {
      // Back to a distance, as a part of the whole way.
      blocked += lamps.near * lamps.far / (d * (lamps.far - lamps.near) + lamps.near);
      found += 1;
    }
  }
  if (found == 0) { return 1; }
  let blocker = min(blocked / found, far);
  let wide = clamp(lamps.size * (far - blocker) / max(blocker, 0.5), 0.02 * far, 0.25 * far);
  var sum = 0.0;
  for (var i = 0; i < 10; i++) {
    let r = sqrt((f32(i) + start) / 10) * wide;
    let angle = turned + f32(i) * 2.3999632;
    let spot = spotOf(way + (cos(angle) * side + sin(angle) * other) * r);
    sum += textureSampleCompareLevel(blockers, nearer, spot.uv, lamp * 6 + spot.face, spot.depth);
  }
  return sum / 10;
}

// A surface in the light of all lamps, on top of the usual light. What can be seen through is lit
// from behind as well.
fn lampLit(before: vec3f, color: vec3f, position: vec3f, normal: vec3f, clear: bool, open: f32, pixel: vec2f) -> vec3f {
  var sum = 0.0;
  for (var i = 0; i < i32(lamps.count); i++) {
    let way = (frame.view * vec4f(lamps.places[i].xyz, 1)).xyz - position;
    let far = length(way);
    if (far >= lamps.far) { continue; }
    let facing = dot(normal, way / far);
    let falls = select(max((facing + 0.15) / 1.15, 0), 0.35 + 0.65 * abs(facing), clear);
    if (falls <= 0) { continue; }
    let part = far / lamps.far;
    let edge = 1 - part * part * part * part;
    let strength = lamps.places[i].w * falls * edge * edge / (1 + far * far / 45);
    // A little off the surface, or it would be in its own shadow.
    let start = position + normal * (0.06 + 0.012 * far) * select(1.0, sign(facing), clear);
    let from_lamp = start - (position + way);
    // The camera only turns and moves, so turning back is easy.
    let world = vec3f(dot(frame.view[0].xyz, from_lamp), dot(frame.view[1].xyz, from_lamp), dot(frame.view[2].xyz, from_lamp));
    sum += strength * seen(i, world, pixel);
  }
  // A little of it comes back in the lamp's own colour, whatever it falls on. However much there is,
  // colours don't turn white at once.
  let light = lamps.color.rgb * lamps.color.a * sum * open * 5.0;
  let more = light * mix(color, vec3f(1), 0.12);
  return before + (1 - before) * (1 - exp(-more));
}

// What a lamp looks like itself.
fn shining(color: vec3f, normal: vec3f, toEye: vec3f) -> vec3f {
  let facing = max(dot(normal, toEye), 0);
  let warm = mix(color, lamps.color.rgb, 0.55);
  return min(mix(warm, vec3f(1), 0.3 * facing * facing * facing), vec3f(1));
}

// Light on its way to somewhere else, caught by the air: a glow around each lamp, but not over what
// stands in front of it.
fn glowAlong(origin: vec3f, along: vec3f, until: f32) -> vec3f {
  var sum = 0.0;
  let core = 4.0;
  for (var i = 0; i < i32(lamps.count); i++) {
    let way = (frame.view * vec4f(lamps.places[i].xyz, 1)).xyz - origin;
    let nearest = dot(way, along);
    let h = dot(way, way) - nearest * nearest + core * core;
    let root = sqrt(h);
    let upTo = until - nearest;
    let whole = atan(upTo / root) + atan(nearest / root);
    let more = root * (upTo / (h + upTo * upTo) + nearest / (h + nearest * nearest));
    sum += lamps.places[i].w * (whole + more) * core * core * core / (h * root);
  }
  return lamps.color.rgb * lamps.color.a * sum * 0.11;
}
`;
