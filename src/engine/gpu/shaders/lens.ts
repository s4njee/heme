import { FRAME, SCREEN } from './common';

/** Blurs what is in front of or behind the distance that is sharp. */
export const LENS = /* wgsl */ `${FRAME}${SCREEN}
@group(1) @binding(0) var picture: texture_2d<f32>;
@group(1) @binding(1) var solids: texture_depth_2d;
@group(1) @binding(2) var veils: texture_depth_2d;

struct Spot {
  color: vec4f,
  // From the eye, and how many pixels it spreads.
  away: f32,
  wide: f32,
}

fn spotAt(place: vec2f) -> Spot {
  let pixel = vec2i(clamp(place, vec2f(0), frame.size - 1));
  var depth = textureLoad(solids, pixel, 0);
  if (depth == 0) { depth = textureLoad(veils, min(pixel, vec2i(textureDimensions(veils)) - 1), 0); }
  var out: Spot;
  out.color = textureLoad(picture, pixel, 0);
  if (depth == 0) {
    out.away = 1e9;
    out.wide = frame.lens.z;
    return out;
  }
  out.away = -zAt(depth);
  out.wide = min(frame.lens.y * abs(out.away - frame.lens.x) / select(out.away, 1.0, frame.orthographic > 0), frame.lens.z);
  return out;
}

@fragment fn lens(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let here = spotAt(at.xy);
  let most = frame.lens.z;
  if (most < 0.5) { return here.color; }
  let empty = here.away > 1e8;
  // The ground is the same all over, so nothing of it has to be mixed.
  let own = select(here.wide, 0.0, empty);
  let count = clamp(most * 1.4, 10, frame.lens.w);
  let noise = fract(52.9829189 * fract(dot(at.xy, vec2f(0.06711056, 0.00583715))));
  let start = 6.2831853 * fract(0.618034 * frame.turn) + noise * 2.4;
  var color = here.color * 0.5;
  var total = 0.5;
  for (var i = 1.0; i <= count; i += 1) {
    // Closer together in the middle, for what is only a little blurred, and counted for less there.
    let part = (i - 0.5) / count;
    let r = part * most;
    let angle = start + i * 2.3999632;
    let there = spotAt(at.xy + r * vec2f(cos(angle), sin(angle)));
    // What is behind can't spread over what is sharp.
    let wide = select(there.wide, min(there.wide, own * 2), there.away > here.away);
    let reaches = smoothstep(r - 1, r + 1, wide);
    color += mix(color / total, there.color, reaches) * part;
    total += part;
  }
  return color / total;
}
`;
