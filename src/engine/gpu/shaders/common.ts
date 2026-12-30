/** Group 0: the camera and the light, the same for everything in a picture. */
export const FRAME = /* wgsl */ `
struct Frame {
  view: mat4x4f,
  projection: mat4x4f,
  unproject: mat4x4f,
  size: vec2f,
  // How many pixels of the picture make one of the page.
  density: f32,
  orthographic: f32,
  near: f32,
  far: f32,
  fogNear: f32,
  fogFar: f32,
  // Towards the light, and how strong it is.
  light: vec4f,
  // The colour, and 1 if it has to be left out.
  background: vec4f,
  ambient: f32,
  celSteps: f32,
  // Counts the pictures that are averaged, so that each looks elsewhere.
  turn: f32,
  fog: f32,
  // How far to look, how dark it gets, how many places to try, how wide to blur.
  occlusion: vec4f,
  // How many steps, and how far; 1 if what can be seen through has dark hollows too.
  shadows: vec4f,
  // The colour, and how wide.
  outline: vec4f,
  outlineThreshold: f32,
  // Which look the whole picture has, as in shaders/arts.ts.
  art: f32,
  // Where this part begins in the whole picture, and how large that is.
  origin: vec2f,
  whole: vec2f,
  spare: vec2f,
  // The distance that is sharp, how fast things blur away from it, the most they do, and how many
  // places to look at for that.
  lens: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;

// Depth is 1 at the near plane and 0 at the far one, which is precise at any distance.
fn depthOf(position: vec3f) -> f32 {
  let clip = frame.projection * vec4f(position, 1);
  return clip.z / clip.w;
}

fn positionAt(pixel: vec2f, depth: f32) -> vec3f {
  let ndc = vec2f(pixel.x / frame.size.x * 2 - 1, 1 - pixel.y / frame.size.y * 2);
  let found = frame.unproject * vec4f(ndc, depth, 1);
  return found.xyz / found.w;
}

fn zAt(depth: f32) -> f32 {
  let found = frame.unproject * vec4f(0, 0, depth, 1);
  return found.z / found.w;
}

// How wide one pixel is at this distance.
fn pixelAt(z: f32) -> f32 {
  return 2 / (frame.projection[1][1] * frame.size.y) * select(-z, 1.0, frame.orthographic > 0);
}

fn fogAt(z: f32) -> f32 {
  return smoothstep(frame.fogNear, frame.fogFar, -z) * frame.fog;
}
`;

/** The light that falls on something: a matt surface with a gloss (GGX), or in steps. */
export const LIGHT = /* wgsl */ `
const PI = 3.14159265;

fn gloss(normal: vec3f, toEye: vec3f, roughness: f32) -> f32 {
  let half = normalize(frame.light.xyz + toEye);
  let nl = max(dot(normal, frame.light.xyz), 0);
  let nv = max(dot(normal, toEye), 0);
  let nh = max(dot(normal, half), 0);
  let vh = max(dot(toEye, half), 0);
  let a = roughness * roughness;
  let a2 = a * a;
  let fresnel = 0.04 + 0.96 * exp2((-5.55473 * vh - 6.98316) * vh);
  let visible = 0.5 / max(nl * sqrt(a2 + (1 - a2) * nv * nv) + nv * sqrt(a2 + (1 - a2) * nl * nl), 1e-6);
  let d = nh * nh * (a2 - 1) + 1;
  return fresnel * visible * a2 / (PI * d * d);
}

// \`kind\` is 0 for light as usual, 1 for steps and 2 for none.
fn lit(color: vec3f, normal: vec3f, toEye: vec3f, roughness: f32, kind: u32, shade: f32) -> vec3f {
  if (kind == 2) { return color; }
  let nl = max(dot(normal, frame.light.xyz), 0);
  let strength = frame.light.w * shade;
  let shine = nl * gloss(normal, toEye, max(roughness, 0.0525));
  if (kind == 1) {
    let steps = ceil((nl / PI + shine) * frame.celSteps) / frame.celSteps;
    return clamp(color * (strength * PI * steps + frame.ambient), vec3f(0.01), vec3f(0.99));
  }
  return clamp(color * (nl * strength + frame.ambient) + shine * strength * PI, vec3f(0.01), vec3f(0.99));
}
`;

/** Group 1: one thing that is drawn. */
export const THING = /* wgsl */ `
struct Thing {
  color: vec4f,
  interior: vec4f,
  border: vec4f,
  board: vec4f,
  // Where a text goes from its place, and what sizes are multiplied with.
  offset: vec4f,
  // What colours and sizes belong to, how many groups there are, and the flags below.
  ways: vec4u,
  // The first number for picking, the mark for all of it, and how many corners there are.
  more: vec4u,
  // Roughness, the size of all of it, and how many rows its letters would have in all.
  finish: vec4f,
}
@group(1) @binding(0) var<uniform> thing: Thing;
@group(1) @binding(1) var<storage, read> shape: array<f32>;
@group(1) @binding(2) var<storage, read> places: array<mat4x4f>;
@group(1) @binding(3) var<storage, read> colors: array<u32>;
@group(1) @binding(4) var<storage, read> sizes: array<f32>;
@group(1) @binding(5) var<storage, read> marks: array<u32>;
@group(1) @binding(6) var<storage, read> clearness: array<u32>;
@group(1) @binding(7) var<storage, read> corners: array<u32>;
@group(1) @binding(8) var<storage, read> glow: array<u32>;

const UNLIT = 1u;
const CEL = 2u;
const TWO_COLORS = 4u;
const SHRINKS = 8u;
const ROUND = 16u;
const FLAT = 32u;
const FLIPPED = 64u;
const CLEAR = 128u;
const SOLID = 512u;
const TWO_SIDED = 1024u;
const GLOWS = 2048u;
// In \`more.y\`: every group has a mark of its own.
const EACH = 256u;

fn has(flag: u32) -> bool { return (thing.ways.w & flag) != 0; }

fn entry(per: u32, instance: u32, group: u32, vertex: u32) -> u32 {
  switch per {
    case 1: { return instance; }
    case 2: { return group; }
    case 3: { return instance * thing.ways.z + group; }
    case 4: { return vertex; }
    case 5: { return instance * thing.more.z + vertex; }
    default: { return 0; }
  }
}

fn rgb(packed: u32) -> vec3f { return unpack4x8unorm(packed).rgb; }

fn colorOf(instance: u32, group: u32, vertex: u32) -> vec3f {
  if (thing.ways.x == 0) { return thing.color.rgb; }
  return rgb(colors[entry(thing.ways.x, instance, group, vertex)]);
}

fn sizeOf(instance: u32, group: u32) -> f32 {
  var size = thing.finish.y;
  if (thing.ways.y != 0) { size = sizes[entry(thing.ways.y, instance, group, 0)]; }
  return size * thing.offset.w;
}

fn byteAt(word: u32, index: u32) -> u32 { return (word >> ((index & 3) * 8)) & 255; }

fn markOf(instance: u32, group: u32) -> u32 {
  if ((thing.more.y & EACH) == 0) { return thing.more.y; }
  let index = instance * thing.ways.z + group;
  return byteAt(marks[index >> 2], index);
}

fn alphaOf(instance: u32, group: u32) -> f32 {
  if (!has(CLEAR)) { return thing.color.a; }
  let index = instance * thing.ways.z + group;
  let clear = f32(byteAt(clearness[index >> 2], index)) / 255;
  return thing.color.a * (1 - select(clear, 0, clear < 0.09));
}

// Whether it is a lamp itself.
fn glows(instance: u32, group: u32) -> bool {
  if (!has(GLOWS)) { return false; }
  let index = instance * thing.ways.z + group;
  return byteAt(glow[index >> 2], index) > 0;
}

fn placed(instance: u32, x: u32) -> vec3f {
  let at = vec4f(shape[x], shape[x + 1], shape[x + 2], 1);
  return (frame.view * (places[instance] * at)).xyz;
}
`;

/** Covers the picture with one triangle. */
export const SCREEN = /* wgsl */ `
@vertex fn screen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1) * 4 - 1, f32(i >> 1) * 4 - 1, 0, 1);
}
`;
