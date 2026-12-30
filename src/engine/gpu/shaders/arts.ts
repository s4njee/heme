/** Looks that change a whole picture: its light, colours, lines and ground together. */
export const ARTS = /* wgsl */ `
const NEON = 1.0;
const PAINTING = 2.0;
const GLASS = 3.0;

fn hash(p: vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Smooth hills and valleys between 0 and 1.
fn hills(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3 - 2 * f);
  let low = mix(mix(hash(i), hash(i + vec3f(1, 0, 0)), u.x), mix(hash(i + vec3f(0, 1, 0)), hash(i + vec3f(1, 1, 0)), u.x), u.y);
  let high = mix(mix(hash(i + vec3f(0, 0, 1)), hash(i + vec3f(1, 0, 1)), u.x), mix(hash(i + vec3f(0, 1, 1)), hash(i + vec3f(1, 1, 1)), u.x), u.y);
  return mix(low, high, u.z);
}

fn clouds(p: vec3f) -> f32 {
  return 0.55 * hills(p) + 0.3 * hills(p * 2.1 + 7.3) + 0.15 * hills(p * 4.3 + 3.1);
}

// Where something is in the molecule, which stays the same when it is turned.
fn unturned(position: vec3f) -> vec3f {
  let p = position - frame.view[3].xyz;
  return vec3f(dot(frame.view[0].xyz, p), dot(frame.view[1].xyz, p), dot(frame.view[2].xyz, p));
}

// In pixels of the page, from the corner of the whole picture.
fn onPage(at: vec2f) -> vec2f { return (at + frame.origin) / frame.density; }

// ── Neon ──

// The purest version of a colour, as a lamp would have it.
fn vivid(color: vec3f) -> vec3f {
  let most = max(color.r, max(color.g, color.b));
  return pow(color / max(most, 0.02), vec3f(1.7)) * (0.55 + 0.45 * most);
}

fn rimOf(normal: vec3f, toEye: vec3f) -> f32 {
  let turned = 1 - abs(dot(normal, toEye));
  return turned * turned;
}

fn neon(color: vec3f, normal: vec3f, toEye: vec3f) -> vec3f {
  return vivid(color) * (0.05 + 0.75 * rimOf(normal, toEye));
}

fn tube(color: vec3f) -> vec3f { return mix(vivid(color), vec3f(1), 0.22); }

// ── Painting ──

const INK = vec3f(0.17, 0.12, 0.11);

// Pigment on paper: light goes through it and comes back, so colours only take away.
fn wash(color: vec3f, normal: vec3f, toEye: vec3f, position: vec3f, open: f32) -> vec3f {
  let place = unturned(position);
  let blotch = clouds(place * 0.16) - 0.5;
  let lit = dot(normal, frame.light.xyz) + 0.5 * blotch;
  let tone = 0.55 * smoothstep(-0.12, 0.1, lit) + 0.45 * smoothstep(0.42, 0.62, lit);
  // It gathers at the edges while it dries.
  let gathers = pow(1 - abs(dot(normal, toEye)), 3);
  let strength = clamp(0.95 + 1.1 * blotch + 0.35 * gathers - 0.5 * tone, 0.22, 1.2);
  let pigment = pow(max(color, vec3f(0.04)), vec3f(strength));
  let shade = mix(vec3f(0.66, 0.62, 0.74), vec3f(1), tone);
  return pigment * shade * mix(vec3f(0.6, 0.54, 0.6), vec3f(1), open);
}

// The grain of the paper, which also holds the paint.
fn paper(at: vec2f) -> f32 {
  let p = onPage(at);
  let rough = hills(vec3f(p * 1.15, 1)) + 0.45 * hills(vec3f(p * vec2f(0.43, 0.5), 5));
  let fibre = hills(vec3f(p.x * 0.09 + p.y * 0.02, p.y * 0.9, 9));
  return 1 + 0.06 * (rough - 0.72) + 0.02 * (fibre - 0.5);
}

// A hand isn't quite steady.
fn wobble(at: vec2f) -> vec2f {
  let p = onPage(at) * 0.05;
  return (vec2f(hills(vec3f(p, 2)), hills(vec3f(p, 21))) - 0.5) * 3.4 * frame.density;
}

// ── Glass ──

// A room to be reflected in: a long window above, a lower one behind to the side, and a dark floor.
fn room(way: vec3f) -> vec3f {
  let above = smoothstep(0.45, 0.62, way.y) * smoothstep(0.95, 0.8, abs(way.x + 0.15));
  let aside = smoothstep(0.62, 0.74, way.x) * smoothstep(0.5, 0.3, abs(way.y));
  let sky = 0.1 + 0.14 * smoothstep(-0.3, 1.0, way.y);
  return vec3f(0.98, 0.99, 1) * above * 1.5 + vec3f(1, 0.86, 0.72) * aside * 0.8 + vec3f(0.75, 0.85, 1) * sky;
}
`;

/** What spreads out from bright places: a small copy of the picture, a smaller one, and so on. */
export const GLOW = (screen: string) => /* wgsl */ `${screen}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var smoothly: sampler;

fn read(uv: vec2f) -> vec4f { return textureSampleLevel(picture, smoothly, uv, 0); }

// Half as large.
fn halved(at: vec2f) -> vec4f {
  let texel = 1 / vec2f(textureDimensions(picture));
  let uv = at * 2 * texel;
  let corners = read(uv + vec2f(-1, -1) * texel) + read(uv + vec2f(1, -1) * texel)
    + read(uv + vec2f(-1, 1) * texel) + read(uv + vec2f(1, 1) * texel);
  return (4 * read(uv) + corners) / 8;
}

@fragment fn smaller(@builtin(position) at: vec4f) -> @location(0) vec4f { return halved(at.xy); }

// The same, of the picture itself, where only what shines counts.
@fragment fn shining(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let found = halved(at.xy).rgb;
  let most = max(found.r, max(found.g, found.b));
  return vec4f(found * smoothstep(0.08, 0.5, most), 1);
}

// Twice as large, and softer.
@fragment fn larger(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let texel = 1 / vec2f(textureDimensions(picture));
  let uv = at.xy * 0.5 * texel;
  let straight = read(uv + vec2f(-1, 0) * texel) + read(uv + vec2f(1, 0) * texel)
    + read(uv + vec2f(0, -1) * texel) + read(uv + vec2f(0, 1) * texel);
  let across = read(uv + vec2f(-0.5, -0.5) * texel) + read(uv + vec2f(0.5, -0.5) * texel)
    + read(uv + vec2f(-0.5, 0.5) * texel) + read(uv + vec2f(0.5, 0.5) * texel);
  return (straight + 2 * across) / 12;
}
`;

/** Lays glass over a picture: bent by it, coloured by it, and with what it reflects on top. */
export const GLAZE = (frame: string, screen: string) => /* wgsl */ `${frame}${screen}
@group(1) @binding(0) var picture: texture_2d<f32>;
@group(1) @binding(1) var shine: texture_2d<f32>;
@group(1) @binding(2) var tint: texture_2d<f32>;
@group(1) @binding(3) var bend: texture_2d<f32>;

fn behind(at: vec2f) -> vec4f {
  let p = clamp(at, vec2f(0.5), frame.size - 0.5) - 0.5;
  let low = vec2i(floor(p));
  let part = p - floor(p);
  let last = vec2i(frame.size) - 1;
  let a = textureLoad(picture, low, 0);
  let b = textureLoad(picture, min(low + vec2i(1, 0), last), 0);
  let c = textureLoad(picture, min(low + vec2i(0, 1), last), 0);
  let d = textureLoad(picture, min(low + vec2i(1, 1), last), 0);
  return mix(mix(a, b, part.x), mix(c, d, part.x), part.y);
}

@fragment fn glaze(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(at.xy);
  let through = textureLoad(tint, pixel, 0).rgb;
  let light = textureLoad(shine, pixel, 0);
  if (light.a == 0) { return textureLoad(picture, pixel, 0); }
  // However many layers there are, it only bends so far. Blue bends most.
  let sum = textureLoad(bend, pixel, 0).xy;
  let way = sum / (1 + 0.45 * length(sum)) * vec2f(-1, 1) * 15 * frame.density;
  let r = behind(at.xy + way * 0.93);
  let g = behind(at.xy + way);
  let b = behind(at.xy + way * 1.08);
  let back = vec4f(r.r, g.g, b.b, g.a);
  let color = 1 - (1 - min(back.rgb * through, vec3f(1))) * exp(-light.rgb);
  return vec4f(color, max(back.a, min(light.a, 1) * 0.85));
}
`;
