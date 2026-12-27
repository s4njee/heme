# Heme v2 — custom renderer backlog

Heme v1 ships on Mol\* (see [plan.md](plan.md), D1). This is the backlog for replacing Mol\*'s **rendering** with our own in v2. Nothing here blocks v1, except the short list in [section 3](#3-what-v1-must-do-to-keep-this-possible).

Status: backlog, not scheduled.

---

## 1. Why build it

| Goal | What it means in practice |
|------|---------------------------|
| **A look of our own** | A signature illustrative style, controlled down to the shader, that reads well on the near-black panel and on a printed page |
| **Teaching visuals Mol\* wasn't built for** | Geometry that can animate: a chain folding from primary to tertiary structure, a representation melting into another, a mechanism playing out |
| **Smaller and faster to start** | Less code to download before the first structure appears |
| **Learning** | Building the graphics is a goal in itself |

**Not a goal:** beating Mol\* on raw speed or on very large assemblies. It is already heavily optimised there. v2 has to be *good enough* on size and *better* on the four goals above.

---

## 2. Decisions to start from

| # | Decision | Proposal | Why |
|---|----------|----------|-----|
| RD1 | What gets replaced | **Rendering only**: scene, geometry, shaders, camera, picking, image export. Keep Mol\*'s parsers, structure model and analysis code. | File parsing, bond perception and assemblies are full of edge cases and add nothing visible. Mol\*'s modules can be imported separately from its renderer. |
| RD2 | Graphics API | **WebGPU only** | Compute shaders for surfaces and morphing, and one set of shaders to maintain. |
| RD3 | Browsers without WebGPU | **Fall back to the v1 Mol\* engine**, loaded only when needed | It already exists behind the same interface, so there is no WebGL2 version of our renderer to write. The cost is keeping both engines working. |
| RD4 | Framework | **A thin layer of our own**, not three.js or Babylon | Molecular scenes are a few primitives drawn in huge numbers, so a general scene graph gives little back. Revisit in R0-S2. |
| RD5 | Rollout | **Opt-in setting first**, default later, one representation at a time | Users always have a working viewer. |
| RD6 | Reactivity | Renderer state stays outside Solid, as in v1 | A frame must never depend on UI re-rendering. |

---

## 3. What v1 must do to keep this possible

These are cheap now and expensive to retrofit. They are tracked in plan.md as **E0-S13**.

- [ ] The `Engine` interface uses only Heme's own types. No Mol\* type appears in a signature outside `src/engine/`.
- [ ] Atoms are identified by a Heme atom reference (object, model, atom index), never by a Mol\* `Loci`.
- [ ] Sessions and share links store Heme's own scene description, never a Mol\* state snapshot. Otherwise every v1 link breaks in v2.
- [ ] Inside `src/engine/`, structure code (parsing, selection, analysis) and rendering code live in separate folders, and only the rendering folder touches the canvas.
- [ ] Style settings are named for what they mean (`stickRadius`, `surfaceOpacity`), not after Mol\* parameters.
- [ ] Screenshot tests (E15-S2) drive the `Engine` interface, so the same tests can run against either engine.

---

## 4. Gates

v2 can stop at any gate without harming v1.

| Gate | When | Continue if |
|------|------|-------------|
| **G0 Start** | After plan.md milestone M3 has shipped | v1 is stable, and at least one goal in section 1 is still something Mol\* can't reasonably give us. Try a custom shader or representation *inside* Mol\* first. |
| **G1 Feasible** | After Epic R0 | The prototype meets the targets below on the weakest test laptop, and RD1 to RD4 hold |
| **G2 Worth it** | After Epics R1 to R3 | Side by side with v1, cartoons and sticks look as good or better, and the first-load saving is real |
| **G3 Default** | After Epics R4 to R7 | Everything in the parity checklist (section 7) passes. Then the setting flips. |

**Starting targets.** Replace these with numbers based on v1's measurements (E0-S7) at G0.

| Measure | Target |
|---------|--------|
| Rotating a 50k-atom structure, integrated graphics | ≥ 60 fps |
| Rotating a structure of about 1M atoms, simplified view | ≥ 30 fps |
| Changing colour on 50k atoms | < 16 ms, no geometry rebuild |
| Hover to highlight | < 50 ms |
| First surface for 4HHB | < 500 ms, UI never blocked |
| Renderer code, compressed | < 300 KB |

---

## 5. Epics and stories

Priorities and sizes follow plan.md: **P0** needed to become the default, **P1** expected in v2, **P2** stretch. **S** ≤ 2 days, **M** ≤ 1 week, **L** > 1 week (split before starting).

### Epic R0 — Prototype

*Answer the risky questions with throwaway code.*

- [ ] **R0-S1** (P0, M) Draw 50k ray-cast spheres and cylinders on WebGPU, and record frame times on a Chromebook, an older Intel laptop and an Apple Silicon Mac.
- [ ] **R0-S2** (P0, S) Build the same scene in three.js's WebGPU renderer. Compare size, speed and code, then confirm or change RD4.
- [ ] **R0-S3** (P0, S) Import Mol\*'s parser and structure model without its renderer. Record the bundle size and confirm RD1.
- [ ] **R0-S4** (P0, S) Check current WebGPU support across the v1 browser matrix, including Safari, Firefox and school-managed Chromebooks. Confirm RD2 and RD3.
- [ ] **R0-S5** (P0, S) Render to an image in CI on a software GPU and confirm the output is stable enough to compare.
- [ ] **R0-S6** (P0, S) Write up the results for G1.

### Epic R1 — Core

- [ ] **R1-S1** (P0, M) Device setup, canvas resizing and high-DPI handling, and recovery from a lost device without losing the session.
- [ ] **R1-S2** (P0, M) A frame graph that declares passes and their textures, so effects can be added or switched off by quality tier.
- [ ] **R1-S3** (P0, M) GPU buffers for atoms: position, radius, colour, visibility and selection flags. Changing colour or visibility updates a buffer and never rebuilds geometry.
- [ ] **R1-S4** (P0, S) Render on demand: no frames are drawn while nothing changes, to save battery.
- [ ] **R1-S5** (P0, M) Camera with orthographic and perspective projection, clipping planes, fog, and smooth transitions between views. It matches v1's framing, so saved scenes look the same.
- [ ] **R1-S6** (P0, S) Depth precision good enough for whole assemblies and close-up ligands in the same scene (reversed depth buffer).
- [ ] **R1-S7** (P0, M) `HemeEngine` implements the `Engine` interface and is selectable by a setting; unsupported features report themselves clearly.
- [ ] **R1-S8** (P1, S) Developer overlay with frame time, draw calls, GPU memory and time per pass.

### Epic R2 — Atoms and bonds

- [ ] **R2-S1** (P0, M) Ray-cast spheres with exact silhouettes and correct depth where they intersect.
- [ ] **R2-S2** (P0, M) Ray-cast cylinders for sticks, with two-colour bonds and rounded ends.
- [ ] **R2-S3** (P0, S) Ball-and-stick, lines and non-bonded markers.
- [ ] **R2-S4** (P1, S) Double, triple and aromatic bonds, oriented to the plane of the ligand.
- [ ] **R2-S5** (P0, S) Dashed lines for measurements and interactions, with a constant on-screen dash size.
- [ ] **R2-S6** (P1, S) Simpler shading for distant atoms, chosen automatically.

### Epic R3 — Cartoons

*The representation people judge a viewer by.*

- [ ] **R3-S1** (P0, L) A smooth curve through the backbone with a stable ribbon direction taken from the peptide planes, with no twists or flips. Handles chain breaks, missing atoms and alternate locations.
- [ ] **R3-S2** (P0, M) Cross-sections for helix, strand and loop, with smooth joins between them and arrowheads on strands.
- [ ] **R3-S3** (P0, M) Nucleic acids: backbone tube, with bases as blocks or ladder rungs.
- [ ] **R3-S4** (P0, S) Per-residue colour with a choice of sharp or blended boundaries.
- [ ] **R3-S5** (P0, S) Side-chain sticks meet the cartoon cleanly, with no gap at Cα.
- [ ] **R3-S6** (P1, S) Styles: tube, putty by B-factor, cylindrical helices, flat sheets.
- [ ] **R3-S7** (P0, S) A "difficult cases" test set: short helices, β-bulges, proline kinks, Cα-only models, cyclic peptides, single-residue chains.
- [ ] **R3-S8** (P1, M) Build cartoon geometry in a compute shader, so moving atoms can update it every frame. Epic R8 depends on this.

### Epic R4 — Surfaces and volumes

- [ ] **R4-S1** (P0, L) Solvent-excluded surface built from a distance grid in compute shaders, with quality tiers and a cap on memory use.
- [ ] **R4-S2** (P0, S) Colour the surface by its nearest atom, updating without a rebuild.
- [ ] **R4-S3** (P1, M) Solvent-accessible and Gaussian surfaces.
- [ ] **R4-S4** (P0, M) Correct transparency for overlapping surfaces, with cartoon and ligand visible inside.
- [ ] **R4-S5** (P1, S) Mesh and dot styles.
- [ ] **R4-S6** (P1, M) Clipping through a surface shows a solid cap instead of a hollow shell, for looking into binding pockets.
- [ ] **R4-S7** (P1, M) Electron density and cryo-EM contours, with the level adjustable by dragging.
- [ ] **R4-S8** (P2, M) Direct volume rendering for cryo-EM maps.

### Epic R5 — Picking, selection and labels

- [ ] **R5-S1** (P0, M) Pick the exact atom or residue under the pointer from an ID texture, read back without stalling the frame.
- [ ] **R5-S2** (P0, S) Hover and selection highlights that stay visible on every representation and colour scheme.
- [ ] **R5-S3** (P0, S) Selection outline that remains visible through other geometry.
- [ ] **R5-S4** (P0, M) Sharp text labels at any zoom, with an outline, and sensible hiding behind geometry.
- [ ] **R5-S5** (P1, M) Labels move to avoid overlapping each other.
- [ ] **R5-S6** (P2, S) Lasso and rectangle selection.

### Epic R6 — Lighting and style

- [ ] **R6-S1** (P0, M) Lighting tuned for the near-black panel (`#0c0909`), with matte, glossy and flat materials.
- [ ] **R6-S2** (P0, M) Ambient occlusion, so pockets and grooves read as depth.
- [ ] **R6-S3** (P0, S) Outlines drawn from depth and normals, with adjustable thickness.
- [ ] **R6-S4** (P1, M) Soft shadows.
- [ ] **R6-S5** (P0, M) Anti-aliasing that also works on ray-cast atoms, sharpening further when the camera stops.
- [ ] **R6-S6** (P1, M) **The Heme style:** a signature illustrative look, designed on screen and in print, and offered as a preset.
- [ ] **R6-S7** (P1, S) Presets approximating PyMOL's `ray_trace_mode` 0 to 3.
- [ ] **R6-S8** (P2, S) Focus effect that softens and dims everything except the current selection.
- [ ] **R6-S9** (P2, L) Path-traced still images for publication figures.

### Epic R7 — Export, scale and quality

- [ ] **R7-S1** (P0, M) Image export at any size by rendering in tiles, with outlines and occlusion matching across tile edges and a true transparent background.
- [ ] **R7-S2** (P0, M) v1 sessions and share links open in v2 with the same camera, colours and representations.
- [ ] **R7-S3** (P0, M) Assemblies are drawn as instances, so symmetric copies cost almost no memory.
- [ ] **R7-S4** (P1, L) Very large structures: skip what is off screen or hidden, and simplify what is far away.
- [ ] **R7-S5** (P0, S) Quality tiers picked by a quick benchmark, and lowered automatically if frames drop.
- [ ] **R7-S6** (P0, M) The v1 screenshot suite runs against both engines, with a page showing the differences side by side.
- [ ] **R7-S7** (P0, S) Fall back to Mol\* automatically when WebGPU is missing or fails, with a short explanation.
- [ ] **R7-S8** (P1, M) Movie export at a fixed frame rate, independent of how fast the machine renders.
- [ ] **R7-S9** (P1, S) Export geometry as GLB and STL.

### Epic R8 — Teaching visuals

*What the custom renderer is for. Design one of these early, so R1 to R3 don't rule it out.*

- [ ] **R8-S1** (P1, M) Animate between representations: cartoon grows out of the backbone, sticks inflate into a surface.
- [ ] **R8-S2** (P1, L) **Levels of structure:** a chain goes from a straight sequence, to helices and strands, to the folded protein, to the assembly. Labelled as an illustration, not a folding simulation.
- [ ] **R8-S3** (P1, M) Morph between two conformations with the cartoon rebuilt every frame, such as hemoglobin T to R.
- [ ] **R8-S4** (P1, M) Exploded view that pulls chains apart along their interfaces.
- [ ] **R8-S5** (P2, M) Animated hydrogen bonds and charges for the binding-site view.
- [ ] **R8-S6** (P2, L) Enzyme mechanism steps, with bonds breaking and forming and electron-pushing arrows.
- [ ] **R8-S7** (P2, M) Dynamic mode that shows flexibility as gentle motion scaled by B-factor or by the spread of an NMR ensemble. It respects the reduced-motion setting.

---

## 6. Suggested order

1. **R0**, then gate **G1**.
2. **A thin slice:** R1, plus R2-S1, R2-S2, R3-S1, R3-S2, R5-S1 and R6-S1. This gives a cartoon with a ligand that you can rotate and click.
3. **The rest of R2 and R3**, then gate **G2**.
4. **R4 to R7**, P0 stories first, then gate **G3**.
5. **R8**, which is where v2 starts to pay off. R8-S1 can come earlier as a motivating demo.

---

## 7. Parity checklist for G3

The custom renderer becomes the default when all of these hold:

- [ ] Every P0 and P1 representation and colour scheme in plan.md Epics 3 and 4 is supported.
- [ ] Measurements, labels, interactions, scenes and image export work.
- [ ] A set of saved v1 sessions opens correctly.
- [ ] The section 4 targets are met on the weakest test laptop.
- [ ] The difficult-cases cartoon set (R3-S7) has been checked by eye against Mol\*.
- [ ] Losing the GPU device, or having no WebGPU, never leaves a blank viewer.

Electron density, cryo-EM maps and trajectories may stay on Mol\* past G3 if the switch between engines is seamless.

---

## 8. Risks

| Risk | Mitigation |
|------|------------|
| The renderer absorbs all the time and student features stall | It doesn't start before v1's M3, and each gate is a real chance to stop |
| Two engines to maintain | Both sit behind one interface and share one test suite. Set a date after G3 to decide whether Mol\*'s renderer can go. |
| Cartoons look almost right, which reads as wrong | R3 comes early, with a fixed set of difficult cases and side-by-side review |
| Ray-cast atoms are slow on weak GPUs, because writing depth disables some hardware optimisations | Measured first, in R0-S1. Fall back to low-polygon meshes at the lowest quality tier. |
| WebGPU behaves differently across GPUs and drivers | Test on real hardware at every gate, and keep the Mol\* fallback |
| Mol\*'s data modules turn out to be tied to its renderer, or too large | Checked in R0-S3, before anything is built on them |
| Code borrowed from Mol\* or other viewers | Check each licence before porting, and keep its notices |

---

## 9. Open questions

1. Which goal in section 1 matters most? If it's the look, custom shaders inside Mol\* may get most of the way at a fraction of the cost.
2. Which teaching visual should lead v2? It shapes how geometry is stored.
3. Could the renderer be a separate open-source package? That would affect how `src/engine/` is laid out.
