import { ARTS } from './arts';
import { FRAME, LIGHT, SCREEN } from './common';
import { LAMPS } from './lamps';

const WITHIN = /* wgsl */ `
fn within(pixel: vec2i) -> vec2i { return clamp(pixel, vec2i(0), vec2i(frame.size) - 1); }
`;

/** What the first pass left behind, read by the ones after it. */
const LEFT = /* wgsl */ `${WITHIN}
@group(1) @binding(0) var colors: texture_2d<f32>;
@group(1) @binding(1) var normals: texture_2d<f32>;
@group(1) @binding(2) var depths: texture_depth_2d;
// Of the whole picture, but small, if this is only a part of it.
@group(1) @binding(3) var wholeDepths: texture_depth_2d;

fn outside(at: vec2f) -> bool { return any(at < vec2f(0)) || any(at >= frame.size); }

// What is beside this part, up to the edge of the whole picture.
fn depthBeside(at: vec2f) -> f32 {
  let size = vec2f(textureDimensions(wholeDepths));
  let there = floor((at + frame.origin) / frame.whole * size);
  return textureLoad(wholeDepths, vec2i(clamp(there, vec2f(0), size - 1)), 0);
}

fn unfold(e: vec2f) -> vec3f {
  var n = vec3f(e, 1 - abs(e.x) - abs(e.y));
  let t = max(-n.z, 0);
  n.x += select(t, -t, n.x >= 0);
  n.y += select(t, -t, n.y >= 0);
  return normalize(n);
}

fn pixelOf(position: vec3f) -> vec2f {
  let clip = frame.projection * vec4f(position, 1);
  return (clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5) * frame.size;
}

// A different number for each pixel of a small square, and again for each picture.
fn noise(pixel: vec2i) -> f32 {
  let p = vec2f(pixel) + 5.588238 * frame.turn;
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}
`;

/** Finds where a line belongs around something. */
const OUTLINE = /* wgsl */ `
struct Edge { depth: f32, at: vec2i }

fn stepAt(depth: f32) -> f32 {
  return pixelAt(select(zAt(depth), -frame.far, depth == 0)) * frame.outlineThreshold;
}

// What stands in front of this pixel just beside it. Its depth is 0 if there is nothing.
fn outlined(depths: texture_depth_2d, pixel: vec2i) -> Edge {
  let own = textureLoad(depths, pixel, 0);
  let wide = i32(frame.outline.w);
  let nothing = -2 * frame.far;
  let z = select(zAt(own), nothing, own == 0);
  let step = stepAt(own);
  var nearest = Edge(0, pixel);
  for (var y = -wide; y <= wide; y++) {
    for (var x = -wide; x <= wide; x++) {
      if (x * x + y * y > wide * wide + 1) { continue; }
      let at = within(pixel + vec2i(x, y));
      let d = textureLoad(depths, at, 0);
      if (d <= own || d <= nearest.depth) { continue; }
      if (zAt(d) - z > step) { nearest = Edge(d, at); }
    }
  }
  if (nearest.depth > 0 && own > 0) {
    // On a slope, the pixel on the other side is as much further away. That is no edge.
    var bend = 0.0;
    for (var i = 0; i < 2; i++) {
      let beside = vec2i(1 - i, i);
      let a = textureLoad(depths, within(pixel - beside), 0);
      let b = textureLoad(depths, within(pixel + beside), 0);
      bend = max(bend, abs(select(zAt(a), nothing, a == 0) + select(zAt(b), nothing, b == 0) - 2 * z));
    }
    if (bend < step * 0.75) { nearest.depth = 0; }
  }
  return nearest;
}
`;

/** How closed in each place is: how much of the half ball above it lies inside something. */
export const OCCLUSION = /* wgsl */ `${FRAME}${LEFT}${SCREEN}
@group(2) @binding(0) var solids: texture_depth_2d;
@group(2) @binding(1) var veils: texture_depth_2d;
@group(2) @binding(2) var opacity: texture_2d<f32>;
// Whether there is anything to see through that counts.
override veiled = false;

// How much something at this depth closes in a place on the half ball, seen from its middle.
fn closing(depth: f32, place: f32, middle: f32) -> f32 {
  if (depth == 0) { return 0; }
  let z = zAt(depth);
  if (z < place + 0.025) { return 0; }
  let near = saturate(frame.occlusion.x / max(abs(middle - z), 1e-4));
  return near * near * near * (near * (near * 6 - 15) + 10);
}

@fragment fn occlusion(@builtin(position) at: vec4f) -> @location(0) f32 {
  let pixel = vec2i(at.xy);
  let depth = textureLoad(depths, pixel, 0);
  if (depth == 0) { return 1; }
  let position = positionAt(at.xy, depth);
  let normal = unfold(textureLoad(normals, pixel, 0).xy);
  let side = normalize(cross(normal, select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(normal.y) > 0.9)));
  let other = cross(normal, side);
  let radius = frame.occlusion.x;
  let count = i32(frame.occlusion.z);
  let start = noise(pixel);
  let turned = fract(start * 7.13 + 0.61803 * frame.turn);
  var closed = 0.0;
  for (var i = 0; i < count; i++) {
    // Evenly over the half ball, more of them close by.
    let u = (f32(i) + start) / f32(count);
    let angle = 6.2831853 * (f32(i) * 0.61803399 + turned);
    let up = fract(f32(i) * 0.7548777 + start);
    let flat = sqrt(1 - up * up);
    let way = (cos(angle) * side + sin(angle) * other) * flat + normal * up;
    let place = position + way * radius * (0.1 + 0.9 * u * u);
    let at_place = pixelOf(place);
    if (any(frame.whole != frame.size) && outside(at_place)) {
      closed += closing(depthBeside(at_place), place.z, position.z);
      continue;
    }
    let there = within(vec2i(floor(at_place)));
    var closes = closing(textureLoad(solids, there, 0), place.z, position.z);
    if (veiled) {
      let veil = closing(textureLoad(veils, there, 0), place.z, position.z);
      closes = max(closes, veil * textureLoad(opacity, there, 0).r);
    }
    closed += closes;
  }
  return clamp(1 - frame.occlusion.y * closed / f32(count), 0.01, 1);
}
`;

/** Evens out the noise, but not across edges. */
export const BLUR = /* wgsl */ `${FRAME}${LEFT}${SCREEN}
@group(2) @binding(0) var open: texture_2d<f32>;
@fragment fn blur(@builtin(position) at: vec4f) -> @location(0) f32 {
  let pixel = vec2i(at.xy);
  let depth = textureLoad(depths, pixel, 0);
  if (depth == 0) { return 1; }
  let z = zAt(depth);
  let normal = unfold(textureLoad(normals, pixel, 0).xy);
  let reach = i32(frame.occlusion.w);
  let tolerance = 1 + 6 * pixelAt(z);
  var sum = 0.0;
  var weights = 0.0;
  for (var y = -reach; y <= reach; y++) {
    for (var x = -reach; x <= reach; x++) {
      let p = within(pixel + vec2i(x, y));
      let d = textureLoad(depths, p, 0);
      if (d == 0) { continue; }
      let alike = max(dot(normal, unfold(textureLoad(normals, p, 0).xy)), 0);
      let weight = exp(-abs(zAt(d) - z) / tolerance) * alike * alike + 1e-5;
      sum += textureLoad(open, p, 0).r * weight;
      weights += weight;
    }
  }
  return sum / weights;
}
`;

/** Puts it all together: light, shadows, lines around things, and fog. */
export const SHADE = /* wgsl */ `${FRAME}${LIGHT}${LEFT}${OUTLINE}${LAMPS(3)}${ARTS}${SCREEN}
@group(2) @binding(0) var open: texture_2d<f32>;

// Follows the light back, looking for something in the way.
fn shadow(position: vec3f, pixel: vec2i) -> f32 {
  let count = i32(frame.shadows.x);
  let step = frame.light.xyz * frame.shadows.y / frame.shadows.x;
  let start = noise(pixel);
  for (var i = 0; i < count; i++) {
    let place = position + step * (f32(i) + 0.4 + 0.6 * start);
    let at = pixelOf(place);
    let c = (at + frame.origin) / frame.whole;
    if (any(c < vec2f(0)) || any(c >= vec2f(1))) { return 1; }
    var found = 0.0;
    if (outside(at)) { found = depthBeside(at); } else { found = textureLoad(depths, vec2i(at), 0); }
    if (found > 0 && zAt(found) > place.z) {
      let fade = max(12 * abs(c - 0.5) - 5, vec2f(0));
      return 1 - saturate(1 - dot(fade, fade));
    }
  }
  return 1;
}

// What is behind everything. Glass needs something to bend.
fn groundAt(at: vec2f) -> vec4f {
  var ground = frame.background.rgb;
  if (frame.art == PAINTING) { ground *= paper(at); }
  if (frame.art == GLASS) {
    let from_middle = (at + frame.origin - vec2f(0.5, 0.42) * frame.whole) / frame.whole.y;
    let light = exp(-dot(from_middle, from_middle) * 5);
    ground = ground + (1 - ground) * vec3f(0.13, 0.14, 0.19) * light + (grain(at) - 0.5) / 255;
  }
  return vec4f(ground, 1) * (1 - frame.background.a);
}

@fragment fn shade(@builtin(position) at: vec4f) -> @location(0) vec4f {
  var pixel = vec2i(at.xy);
  let painted = frame.art == PAINTING;
  if (painted) { pixel = within(vec2i(at.xy + wobble(at.xy))); }
  let depth = textureLoad(depths, pixel, 0);
  let ground = groundAt(at.xy);
  var out = ground;
  if (depth > 0) {
    let base = textureLoad(colors, pixel, 0);
    let position = positionAt(at.xy, depth);
    let normal = unfold(textureLoad(normals, pixel, 0).xy);
    let toEye = select(-normalize(position), vec3f(0, 0, 1), frame.orthographic > 0);
    let kind = select(select(0u, 1u, base.a > 0.475), 2u, base.a > 0.975);
    let roughness = (base.a - select(0.0, 0.5, kind == 1)) / 0.45;
    var shade = 1.0;
    if (frame.shadows.x > 0 && kind != 2) { shade = shadow(position, pixel); }
    var color = lit(base.rgb, normal, toEye, roughness, kind, shade);
    var closed = 1.0;
    if (frame.occlusion.y > 0) { closed = textureLoad(open, pixel, 0).r; }
    if (kind != 2) {
      if (frame.art == NEON) { color = neon(base.rgb, normal, toEye); }
      if (painted) { color = wash(base.rgb, normal, toEye, position, closed) * frame.background.rgb * paper(at.xy); }
    }
    if (lamps.count > 0 && base.a > 0.955 && base.a < 0.975) {
      color = shining(base.rgb, normal, toEye);
    } else {
      if (!painted) { color *= closed; }
      // The light of a lamp in a pocket isn't what has a hard time getting there.
      if (lamps.count > 0 && kind != 2) {
        color = lampLit(color, base.rgb, position, normal, false, 0.5 + 0.5 * closed, at.xy);
      }
    }
    out = mix(vec4f(color, 1), ground, fogAt(position.z));
  }
  if (frame.outline.w > 0) {
    let found = outlined(depths, pixel);
    let edge = found.depth;
    if (edge > 0) {
      var ink = vec4f(frame.outline.rgb, 1);
      if (frame.art == NEON) { ink = vec4f(tube(textureLoad(colors, found.at, 0).rgb), 1); }
      if (painted) {
        // The pen presses harder in some places than in others.
        let press = 0.45 + 0.75 * clouds(vec3f(onPage(at.xy) * 0.05, 4));
        ink = mix(out, vec4f(INK, 1), min(press, 0.92));
      }
      out = mix(ink, ground, fogAt(zAt(edge)));
    }
  }
  if (lamps.count > 0) {
    let position = positionAt(at.xy, max(depth, 1e-6));
    var origin = vec3f(0);
    if (frame.orthographic > 0) { origin = vec3f(position.xy, 0); }
    // So faint that its steps would show, if they weren't mixed up.
    let mixed = (grain(at.xy) - 0.5) / 255;
    let glow = max(glowAlong(origin, normalize(position - origin), length(position - origin)) + mixed, vec3f(0));
    out = vec4f(out.rgb + glow, max(out.a, max(glow.r, max(glow.g, glow.b))));
  }
  return out;
}
`;

/** Lays what can be seen through over the rest, with its own lines and dark hollows. */
export const OVER = /* wgsl */ `${FRAME}${WITHIN}${OUTLINE}${ARTS}${SCREEN}
@group(1) @binding(0) var sum: texture_2d<f32>;
@group(1) @binding(1) var hidden: texture_2d<f32>;
@group(1) @binding(2) var solids: texture_depth_2d;
@group(1) @binding(3) var veils: texture_depth_2d;
@group(1) @binding(4) var opacity: texture_2d<f32>;
@group(1) @binding(5) var open: texture_2d<f32>;

@fragment fn over(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(at.xy);
  let through = textureLoad(hidden, pixel, 0).r;
  var out = vec4f(0);
  if (through <= 0.999) {
    let s = textureLoad(sum, pixel, 0);
    out = vec4f(s.rgb / max(s.a, 1e-6), 1) * (1 - through);
    if (frame.shadows.z > 0) { out = vec4f(out.rgb * textureLoad(open, pixel, 0).r, out.a); }
  }
  if (frame.outline.w > 0) {
    let edge = outlined(veils, pixel);
    let solid = textureLoad(solids, pixel, 0);
    // Where it touches something solid, that has a line already or needs none.
    let apart = solid == 0 || abs(zAt(edge.depth) - zAt(solid)) >= stepAt(solid);
    if (edge.depth > 0 && apart) {
      if (outlined(solids, pixel).depth > edge.depth) { discard; }
      let ink = min(2 * textureLoad(opacity, edge.at, 0).r, 1) * (1 - fogAt(zAt(edge.depth)));
      var color = frame.outline.rgb;
      if (frame.art == NEON) {
        let s = textureLoad(sum, edge.at, 0);
        color = mix(s.rgb / max(s.a, 1e-6), vec3f(1), 0.15);
      }
      if (frame.art == PAINTING) { color = INK; }
      out = vec4f(color, 1) * max(out.a, ink);
    }
  }
  if (out.a < 0.001) { discard; }
  return out;
}
`;

/** Copies one picture onto another. How much of it counts is up to the blending. */
export const COPY = /* wgsl */ `${SCREEN}
@group(0) @binding(0) var picture: texture_2d<f32>;
@fragment fn copy(@builtin(position) at: vec4f) -> @location(0) vec4f {
  return textureLoad(picture, vec2i(at.xy), 0);
}
`;

/** The last step: smooth edges if there is only one picture yet, and mark what is marked. */
export const PRESENT = /* wgsl */ `${SCREEN}
struct Marks {
  // Colours, and how strongly they tint.
  pointed: vec4f,
  selected: vec4f,
  // Colours of the lines around them, and how wide those are.
  pointedEdge: vec4f,
  selectedEdge: vec4f,
  // How much of the lines shows behind things, whether there are marks, whether to smooth, and how
  // much spreads from what shines.
  ways: vec4f,
}
@group(0) @binding(0) var<uniform> marks: Marks;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var mask: texture_2d<f32>;
@group(0) @binding(3) var smoothly: sampler;
@group(0) @binding(4) var glow: texture_2d<f32>;
@group(0) @binding(5) var flow: texture_2d<f32>;

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }

// FXAA, the short version: blur along edges.
fn smoothed(at: vec2f) -> vec4f {
  let texel = 1 / vec2f(textureDimensions(picture));
  let uv = at * texel;
  let middle = textureSampleLevel(picture, smoothly, uv, 0);
  let nw = luma(textureSampleLevel(picture, smoothly, uv + vec2f(-1, -1) * texel, 0).rgb);
  let ne = luma(textureSampleLevel(picture, smoothly, uv + vec2f(1, -1) * texel, 0).rgb);
  let sw = luma(textureSampleLevel(picture, smoothly, uv + vec2f(-1, 1) * texel, 0).rgb);
  let se = luma(textureSampleLevel(picture, smoothly, uv + vec2f(1, 1) * texel, 0).rgb);
  let m = luma(middle.rgb);
  let low = min(m, min(min(nw, ne), min(sw, se)));
  let high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.04, high * 0.125)) { return middle; }
  var way = vec2f((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  let reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  way = clamp(way / (min(abs(way.x), abs(way.y)) + reduce), vec2f(-8), vec2f(8)) * texel;
  let a = 0.5 * (textureSampleLevel(picture, smoothly, uv - way / 6, 0) + textureSampleLevel(picture, smoothly, uv + way / 6, 0));
  let b = 0.5 * a + 0.25 * (textureSampleLevel(picture, smoothly, uv - way / 2, 0) + textureSampleLevel(picture, smoothly, uv + way / 2, 0));
  let l = luma(b.rgb);
  return select(b, a, l < low || l > high);
}

fn maskAt(pixel: vec2i) -> vec4f {
  return textureLoad(mask, clamp(pixel, vec2i(0), vec2i(textureDimensions(mask)) - 1), 0);
}

@fragment fn present(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(at.xy);
  var out: vec4f;
  if (marks.ways.z > 0) { out = smoothed(at.xy); } else { out = textureLoad(picture, pixel, 0); }
  if (marks.ways.w > 0) {
    let spread = marks.ways.w * textureSampleLevel(glow, smoothly, at.xy / vec2f(textureDimensions(picture)), 0).rgb;
    // Never quite white, however much comes together.
    let sum = 1 - (1 - min(out.rgb, vec3f(1))) * exp(-spread);
    out = vec4f(sum, max(out.a, max(sum.r, max(sum.g, sum.b))));
  }
  // Lines that shine come last, because their sparks move while the rest stays as it is.
  let lines = textureSampleLevel(flow, smoothly, at.xy / vec2f(textureDimensions(picture)), 0);
  if (any(lines > vec4f(0))) {
    let sum = min(out.rgb * (1 - lines.a) + lines.rgb, vec3f(1));
    out = vec4f(sum, max(out.a + lines.a * (1 - out.a), max(sum.r, max(sum.g, sum.b))));
  }
  if (marks.ways.y == 0) { return out; }
  let here = maskAt(pixel);
  let wide = i32(marks.pointedEdge.w);
  let l = maskAt(pixel - vec2i(wide, 0));
  let r = maskAt(pixel + vec2i(wide, 0));
  let u = maskAt(pixel - vec2i(0, wide));
  let d = maskAt(pixel + vec2i(0, wide));
  // Both parts of a mark count for its outline: the one behind something, and the one in front.
  let whole = max(abs(l.xy + l.zw - r.xy - r.zw), abs(u.xy + u.zw - d.xy - d.zw));
  let shown = max(max(l.xy, r.xy), max(max(u.xy, d.xy), here.xy));
  let edge = saturate(whole) * mix(vec2f(marks.ways.x), vec2f(1), saturate(shown * 2));
  var color = out.rgb;
  color = mix(color, marks.selected.rgb, marks.selected.a * here.y);
  color = mix(color, marks.pointed.rgb, marks.pointed.a * here.x);
  color = mix(color, marks.selectedEdge.rgb, edge.y);
  color = mix(color, marks.pointedEdge.rgb, edge.x);
  return vec4f(color, out.a);
}
`;
