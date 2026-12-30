import { ARTS } from './arts';
import { FRAME } from './common';

/**
 * Lines that shine, piece by piece. They have soft edges of their own, so that one picture is enough,
 * and sparks can move while everything else rests.
 */
export const FLOW = /* wgsl */ `${FRAME}${ARTS}
struct Flow {
  low: vec3f,
  // How far the sparks are on their way to where the next one was.
  round: f32,
  middle: vec3f,
  apart: f32,
  high: vec3f,
}
struct Point {
  place: vec3f,
  line: f32,
  // Which colour it has, from -1 to 1.
  value: f32,
  // How far a spark has come when it gets here.
  come: f32,
  strong: f32,
  shown: f32,
}
@group(1) @binding(0) var<uniform> flow: Flow;
@group(1) @binding(1) var<storage, read> points: array<Point>;
@group(2) @binding(0) var solidDepth: texture_depth_2d;
@group(2) @binding(1) var frontDepth: texture_depth_2d;
@group(2) @binding(2) var front: texture_2d<f32>;

struct Piece {
  @builtin(position) clip: vec4f,
  // Where it begins and ends in the picture, in pixels, and how far away that is.
  @location(0) @interpolate(flat) ends: vec4f,
  @location(1) @interpolate(flat) far: vec2f,
  @location(2) @interpolate(flat) come: vec2f,
  @location(3) @interpolate(flat) value: vec2f,
  @location(4) @interpolate(flat) strong: vec2f,
  @location(5) @interpolate(flat) shown: vec2f,
}

// How thick the bright middle is, in ångströms, and how much wider its glow.
const THIN = 0.1;
const WIDE = 9.0;

// In pixels.
fn blurAt(z: f32) -> f32 {
  let much = frame.lens.y * abs(-z - frame.lens.x) / select(-z, 1.0, frame.orthographic > 0);
  return min(much, frame.lens.z);
}

fn middleAt(z: f32) -> f32 { return max(THIN / pixelAt(z), 0.62 * frame.density); }

fn inPicture(at: vec3f) -> vec2f {
  let clip = frame.projection * vec4f(at, 1);
  return (clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5) * frame.size;
}

@vertex fn along(@builtin(vertex_index) v: u32) -> Piece {
  let i = v / 6;
  let corner = array(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1))[v % 6];
  let a = points[i];
  let b = points[i + 1];
  var out: Piece;
  if (a.line != b.line) { return out; }
  let near3 = (frame.view * vec4f(a.place, 1)).xyz;
  let next3 = (frame.view * vec4f(b.place, 1)).xyz;
  if (max(near3.z, next3.z) > -frame.near) { return out; }
  let start = inPicture(near3);
  let end = inPicture(next3);
  // A box around it, with room for its glow on all sides.
  let room = max(middleAt(near3.z) + blurAt(near3.z), middleAt(next3.z) + blurAt(next3.z)) * WIDE;
  let far = length(end - start);
  let way = select(vec2f(1, 0), (end - start) / far, far > 1e-3);
  let across = vec2f(-way.y, way.x);
  let pixel = mix(start - way * room, end + way * room, corner.x) + across * room * (corner.y * 2 - 1);
  out.clip = vec4f((pixel / frame.size - 0.5) * vec2f(2, -2), 0.5, 1);
  out.ends = vec4f(start, end);
  out.far = vec2f(near3.z, next3.z);
  out.come = vec2f(a.come, b.come);
  out.value = vec2f(a.value, b.value);
  out.strong = vec2f(a.strong, b.strong);
  out.shown = vec2f(a.shown, b.shown);
  return out;
}

// Where two pieces meet, the brighter one counts, so their round ends don't show.
@fragment fn flowing(in: Piece) -> @location(0) vec4f {
  let pixel = vec2i(in.clip.xy);
  let way = in.ends.zw - in.ends.xy;
  let t = saturate(dot(in.clip.xy - in.ends.xy, way) / max(dot(way, way), 1e-6));
  let off = length(in.clip.xy - in.ends.xy - way * t);
  let z = mix(in.far.x, in.far.y, t);
  let thin = middleAt(z);
  let blur = blurAt(z);
  if (off > (thin + blur) * WIDE) { discard; }
  let strong = mix(in.strong.x, in.strong.y, t);

  // It fades into what it goes into.
  let solid = textureLoad(solidDepth, pixel, 0);
  var there = mix(in.shown.x, in.shown.y, t) * (1 - fogAt(z));
  if (solid > 0) { there *= smoothstep(-0.15, 0.6, z - zAt(solid)); }
  if (textureDimensions(frontDepth).x > 1) {
    let veil = textureLoad(frontDepth, pixel, 0);
    if (veil > 0 && zAt(veil) > z) { there *= 1 - 0.85 * textureLoad(front, pixel, 0).r; }
  }
  if (there < 0.004) { discard; }

  // A spark is brightest at its head, and leaves a tail that gets thinner.
  let part = fract(mix(in.come.x, in.come.y, t) / flow.apart - flow.round);
  let head = 1 - smoothstep(0.95, 1.0, part);
  let spark = pow(part / 0.95, 6) * head;

  let wide = thin * (0.85 + 0.75 * spark) + blur;
  let d = off / wide;
  // Out of focus, the same light is spread over more.
  let spread = thin / (thin + blur);
  let core = exp(-d * d);
  let halo = exp(-0.7 * d) * (1 - smoothstep(0.75, 1.0, off / ((thin + blur) * WIDE)));

  let v = clamp(mix(in.value.x, in.value.y, t), -1.0, 1.0);
  let own = select(mix(flow.middle, flow.high, v), mix(flow.middle, flow.low, -v), v < 0);
  let rest = 0.34 + 0.4 * strong;
  let painted = frame.art == PAINTING;
  let dark = !painted && dot(frame.background.rgb, vec3f(0.3, 0.59, 0.11)) < 0.4;
  if (dark) {
    let hue = vivid(own);
    let line = mix(hue, own, 0.4) * core * (rest + 0.9 * spark);
    let hot = vec3f(1) * core * core * spark * 0.55;
    let around = hue * halo * (0.2 * rest + 0.36 * spark);
    let light = (line + hot + around) * there * spread;
    return vec4f(light, 0);
  }
  // On light ground there is nothing to add light to, so they are drawn in ink.
  let ink = pow(own, vec3f(1.5));
  let covers = saturate(core * (0.35 + 0.5 * rest + 0.6 * spark) + 0.22 * halo * spark) * there * spread;
  return vec4f(ink * covers, covers);
}
`;
