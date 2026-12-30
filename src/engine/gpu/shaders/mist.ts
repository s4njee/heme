import { ARTS } from './arts';
import { FRAME, SCREEN } from './common';
import { LAMPS } from './lamps';

/** Which pixel of the picture one of the mist's stands for. Each picture takes another of four. */
const HALF = /* wgsl */ `
fn aside() -> vec2i {
  let turn = i32(frame.turn);
  return vec2i((turn + (turn >> 1)) & 1, turn & 1);
}
fn pixelFor(small: vec2i) -> vec2i {
  return clamp(2 * small + aside(), vec2i(0), vec2i(frame.size) - 1);
}
`;

/**
 * Follows the view through a map and gathers what shines on the way. On light ground, mist takes
 * light away instead, like ink in water.
 */
export const MIST = /* wgsl */ `${FRAME}${LAMPS(2)}${ARTS}${HALF}${SCREEN}
struct Mist {
  // From ångströms in the scene to the samples of the map.
  toCells: mat4x4f,
  // Its last number says whether the second value of a sample is where between the colours it is.
  color: vec4f,
  middle: vec4f,
  last: vec4f,
  size: vec3f,
  // Where the level is between the lowest and the highest value.
  level: f32,
  // How much one ångström of it hides.
  thickness: f32,
  // How far towards the light to look for more of it, in ångströms.
  shading: f32,
}
@group(1) @binding(0) var<uniform> mist: Mist;
@group(1) @binding(1) var cells: texture_3d<f32>;
@group(1) @binding(2) var smoothly: sampler;
@group(3) @binding(0) var depths: texture_depth_2d;

fn random(seed: vec3f) -> vec3f {
  var p = fract(seed * vec3f(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// How much mist there is, and where between its colours it is, both from 0 to 1.
fn mistAt(place: vec3f) -> vec2f {
  let cell = textureSampleLevel(cells, smoothly, place, 0).rg;
  let above = (cell.r - mist.level) / (1 - mist.level);
  let edge = 0.45 * mist.level;
  let there = smoothstep(mist.level - edge, mist.level + edge, cell.r);
  let much = there * (0.3 + 0.7 * max(above, 0));
  // What fills a hollow is brightest at its walls, so that its shape can be seen.
  if (mist.color.a > 0) {
    let wall = saturate(4 * cell.r * (1 - cell.r));
    return vec2f(smoothstep(0.08, 0.5, cell.r) * (0.16 + 0.84 * wall * wall), cell.g);
  }
  return vec2f(much * smoothstep(0, 1, cell.g), 0);
}

fn colorAt(part: f32) -> vec3f {
  let first = mix(mist.color.rgb, mist.middle.rgb, saturate(2 * part));
  return mix(first, mist.last.rgb, saturate(2 * part - 1));
}

// What one of the lamps sends here, which stands for all of them.
fn lampAt(position: vec3f, world: vec3f, turn: i32) -> vec3f {
  let count = i32(lamps.count);
  let i = turn % count;
  let way = world - lamps.places[i].xyz;
  let far = length(way);
  if (far >= lamps.far || far < 0.01) { return lamps.color.rgb * f32(far < 0.01); }
  let spot = spotOf(way);
  let open = textureSampleCompareLevel(blockers, nearer, spot.uv, i * 6 + spot.face, spot.depth);
  let part = far / lamps.far;
  let edge = 1 - part * part * part * part;
  let strength = open * edge * edge / (1 + far * far / 30);
  return lamps.color.rgb * lamps.color.a * lamps.places[i].w * strength * f32(count);
}

@fragment fn mistAlong(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = pixelFor(vec2i(at.xy));
  let middle = vec2f(pixel) + 0.5;
  let start = positionAt(middle, 1);
  let end = positionAt(middle, textureLoad(depths, pixel, 0));
  let worldStart = unturned(start);
  let world = unturned(end) - worldStart;
  let origin = ((mist.toCells * vec4f(worldStart, 1)).xyz + 0.5) / mist.size;
  let along = (mist.toCells * vec4f(world, 0)).xyz / mist.size;

  // Where it goes into the box of the map, and out again.
  let safe = select(along, vec3f(1e-9), abs(along) < vec3f(1e-9));
  let one = -origin / safe;
  let other = (1 - origin) / safe;
  let first = min(one, other);
  let last = max(one, other);
  let enters = max(max(first.x, max(first.y, first.z)), 0);
  let leaves = min(min(last.x, min(last.y, last.z)), 1);
  if (leaves <= enters) { discard; }

  let whole = length(end - start);
  let far = whole * (leaves - enters);
  // While something moves there is only one picture, and it has to be quick.
  let moving = frame.turn == 0;
  let count = clamp(ceil(far / select(0.4, 0.65, moving)), 4, select(56.0, 32.0, moving));
  let step = far / count;
  let first_grain = grain(middle);
  let light = vec3f(dot(frame.view[0].xyz, frame.light.xyz), dot(frame.view[1].xyz, frame.light.xyz), dot(frame.view[2].xyz, frame.light.xyz));
  let toLight = (mist.toCells * vec4f(light * mist.shading, 0)).xyz / mist.size;

  let painted = frame.art == PAINTING;
  let dark = !painted && dot(frame.background.rgb, vec3f(0.3, 0.59, 0.11)) < 0.4;
  let bright = select(1.0, 0.6, frame.art == NEON);
  var sum = vec3f(0);
  var clear = 1.0;
  for (var i = 0.0; i < count; i += 1) {
    let t = enters + (leaves - enters) * (i + first_grain) / count;
    // Between the samples of a map, straight lines would show. Looking a little aside, each time
    // elsewhere, evens them out.
    let shake = random(vec3f(middle, i + 61 * frame.turn)) + random(vec3f(middle.yx, i + 61 * frame.turn + 17)) - 1;
    let place = origin + along * t + 0.6 * shake / mist.size;
    let found = mistAt(place);
    var much = found.x;
    if (much < 0.002) { continue; }
    var own = colorAt(found.y);
    if (dark) { own = vivid(own); }
    // Thin mist is deep in colour, and only what is dense shines nearly white.
    let deep = pow(own, vec3f(select(2.4, select(1.3, 2.0, frame.art == NEON), mist.color.a > 0)));
    let position = mix(start, end, t);
    much *= 1 - fogAt(position.z);
    let lit = saturate(0.5 + 1.2 * (much - mistAt(place + toLight).x));
    var hue = own;
    if (dark) { hue = bright * (mix(deep, own, much) + 0.5 * much * much * much); } else { hue *= 1 - 0.35 * much; }
    hue *= 0.4 + 0.9 * lit;
    if (lamps.count > 0) {
      let glows = lampAt(position, worldStart + world * t, i32(i) + i32(frame.turn));
      hue = hue * 0.45 + glows * (0.25 + own) * 1.6;
    }
    let through = exp(-mist.thickness * much * step);
    sum += clear * (1 - through) * hue;
    clear *= through;
    if (clear < 0.01) { break; }
  }
  var hidden = 1 - clear;
  if (dark) {
    // It shines more than it hides, so that what is inside can still be seen.
    return vec4f(sum, hidden * 0.3);
  }
  var strength = 0.72;
  if (painted) { strength *= 0.55 + 0.8 * clouds(vec3f(onPage(middle) * 0.02, 9)); }
  return vec4f(min(sum, vec3f(hidden)), hidden) * strength;
}
`;

/** Lays the mist over the picture. It is half as large, so edges are taken from the depths. */
export const OVER_MIST = /* wgsl */ `${FRAME}${HALF}${SCREEN}
@group(1) @binding(0) var small: texture_2d<f32>;
@group(1) @binding(1) var depths: texture_depth_2d;

@fragment fn overMist(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(at.xy);
  let depth = textureLoad(depths, pixel, 0);
  let z = zAt(depth);
  let between = vec2f(pixel - aside()) / 2;
  let corner = vec2i(floor(between));
  let most = vec2i(textureDimensions(small)) - 1;
  // The first picture has its grains side by side, so it looks further around.
  let wide = select(0, 1, frame.turn == 0);
  let reach = 1.0 + f32(wide);
  var sum = vec4f(0);
  var weights = 0.0;
  for (var y = -wide; y <= 1 + wide; y++) {
    for (var x = -wide; x <= 1 + wide; x++) {
      let there = clamp(corner + vec2i(x, y), vec2i(0), most);
      let away = 1 - abs(vec2f(corner + vec2i(x, y)) - between) / reach;
      if (any(away <= vec2f(0))) { continue; }
      let step = abs(zAt(textureLoad(depths, pixelFor(there), 0)) - z);
      let weight = away.x * away.y / (0.02 + step * step);
      sum += textureLoad(small, there, 0) * weight;
      weights += weight;
    }
  }
  var out = sum / max(weights, 1e-9);
  // Without a ground, there is nothing to add light to, and it has to cover as much as it shines.
  if (frame.background.a > 0 && depth == 0) {
    out.a = max(out.a, min(max(out.r, max(out.g, out.b)), 1));
  }
  if (out.a < 0.001) { discard; }
  return out;
}
`;
