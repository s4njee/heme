# Heme v2 — custom renderer backlog

Heme v1 ships on Mol\* (see [plan.md](plan.md), D1). This is the backlog for replacing Mol\*'s **rendering** with our own in v2. Nothing here blocks v1, except the short list in [section 3](#3-what-v1-must-do-to-keep-this-possible).

Status: **started on 28 December 2026.** Our own renderer draws everything that Heme shows, and since 30 December 2026 it is what Heme starts with, because the light from ligands and the lens are on at first. That is ahead of gate G3, whose tests on weaker computers are still to do. Mol\* takes over without WebGPU. Mol\* still works out the shapes, such as the ribbon of a cartoon. See [section 10](#10-where-it-stands).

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
| RD7 | Where to cut | **Swap the canvas, not the engine.** Mol\* goes on building shapes, colours and marks as plain arrays, and `GpuCanvas` stands where its `Canvas3D` was and draws them with WebGPU. Our own shape builders then replace Mol\*'s one at a time. | Every representation, setting and command worked from the first day, so pictures can be compared one to one, and falling back is only a matter of not swapping. The price is that Mol\*'s download doesn't shrink until the last builder is replaced. |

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

- [ ] **R0-S1** (P0, M) Draw 50k ray-cast spheres and cylinders on WebGPU, and record frame times on a Chromebook, an older Intel laptop and an Apple Silicon Mac. *Measured on an Apple Silicon Mac only: see section 10. The Chromebook and the Intel laptop are still to do.*
- [ ] **R0-S2** (P0, S) Build the same scene in three.js's WebGPU renderer. Compare size, speed and code, then confirm or change RD4.
- [ ] **R0-S3** (P0, S) Import Mol\*'s parser and structure model without its renderer. Record the bundle size and confirm RD1.
- [ ] **R0-S4** (P0, S) Check current WebGPU support across the v1 browser matrix, including Safari, Firefox and school-managed Chromebooks. Confirm RD2 and RD3.
- [ ] **R0-S5** (P0, S) Render to an image in CI on a software GPU and confirm the output is stable enough to compare.
- [ ] **R0-S6** (P0, S) Write up the results for G1.

### Epic R1 — Core

- [x] **R1-S1** (P0, M) Device setup, canvas resizing and high-DPI handling, and recovery from a lost device without losing the session.
- [ ] **R1-S2** (P0, M) A frame graph that declares passes and their textures, so effects can be added or switched off by quality tier.
- [x] **R1-S3** (P0, M) GPU buffers for atoms: position, radius, colour, visibility and selection flags. Changing colour or visibility updates a buffer and never rebuilds geometry. *The arrays are Mol\*'s, sent again only where they change.*
- [x] **R1-S4** (P0, S) Render on demand: no frames are drawn while nothing changes, to save battery.
- [x] **R1-S5** (P0, M) Camera with orthographic and perspective projection, clipping planes, fog, and smooth transitions between views. It matches v1's framing, so saved scenes look the same. *It is Mol\*'s own camera, so views are the same to the digit.*
- [x] **R1-S6** (P0, S) Depth precision good enough for whole assemblies and close-up ligands in the same scene (reversed depth buffer).
- [x] **R1-S7** (P0, M) `HemeEngine` implements the `Engine` interface and is selectable by a setting; unsupported features report themselves clearly. As a canvas behind the same engine (RD7). *View options → Drawing → Renderer* switches, and keeps the scene.
- [ ] **R1-S8** (P1, S) Developer overlay with frame time, draw calls, GPU memory and time per pass.

### Epic R2 — Atoms and bonds

- [x] **R2-S1** (P0, M) Ray-cast spheres with exact silhouettes and correct depth where they intersect.
- [x] **R2-S2** (P0, M) Ray-cast cylinders for sticks, with two-colour bonds and rounded ends.
- [x] **R2-S3** (P0, S) Ball-and-stick, lines and non-bonded markers.
- [x] **R2-S4** (P1, S) Double, triple and aromatic bonds, oriented to the plane of the ligand.
- [x] **R2-S5** (P0, S) Dashed lines for measurements and interactions, with a constant on-screen dash size.
- [ ] **R2-S6** (P1, S) Simpler shading for distant atoms, chosen automatically.

### Epic R3 — Cartoons

*The representation people judge a viewer by.* Until these are built, Mol\*'s ribbons are drawn.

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
- [x] **R4-S2** (P0, S) Colour the surface by its nearest atom, updating without a rebuild.
- [ ] **R4-S3** (P1, M) Solvent-accessible and Gaussian surfaces.
- [x] **R4-S4** (P0, M) Correct transparency for overlapping surfaces, with cartoon and ligand visible inside. *Layers are weighted rather than sorted, as in Mol\*, so the order of several layers is approximate. Only the nearest layer has outlines and dark hollows.*
- [x] **R4-S5** (P1, S) Mesh and dot styles.
- [ ] **R4-S6** (P1, M) Clipping through a surface shows a solid cap instead of a hollow shell, for looking into binding pockets.
- [ ] **R4-S7** (P1, M) Electron density and cryo-EM contours, with the level adjustable by dragging.
- [x] **R4-S8** (P2, M) Direct volume rendering, as `mist`, for cryo-EM and X-ray maps alike.

### Epic R5 — Picking, selection and labels

- [x] **R5-S1** (P0, M) Pick the exact atom or residue under the pointer from an ID texture, read back without stalling the frame.
- [x] **R5-S2** (P0, S) Hover and selection highlights that stay visible on every representation and colour scheme.
- [x] **R5-S3** (P0, S) Selection outline that remains visible through other geometry.
- [x] **R5-S4** (P0, M) Sharp text labels at any zoom, with an outline, and sensible hiding behind geometry.
- [ ] **R5-S5** (P1, M) Labels move to avoid overlapping each other.
- [ ] **R5-S6** (P2, S) Lasso and rectangle selection.

### Epic R6 — Lighting and style

- [x] **R6-S1** (P0, M) Lighting tuned for the near-black panel (`#0c0909`), with matte, glossy and flat materials.
- [x] **R6-S2** (P0, M) Ambient occlusion, so pockets and grooves read as depth.
- [x] **R6-S3** (P0, S) Outlines drawn from depth and normals, with adjustable thickness.
- [x] **R6-S4** (P1, M) Soft shadows.
- [x] **R6-S5** (P0, M) Anti-aliasing that also works on ray-cast atoms, sharpening further when the camera stops. *Sixteen pictures are averaged once the camera stops.*
- [ ] **R6-S6** (P1, M) **The Heme style:** a signature illustrative look, designed on screen and in print, and offered as a preset.
- [x] **R6-S7** (P1, S) Presets approximating PyMOL's `ray_trace_mode` 0 to 3.
- [x] **R6-S10** (P1, M) **Looks for the whole picture:** neon, a painting and glass, one click each. *The Look button in the toolbar, or `look`. Each sets a background with it and goes with every style, lamps included. Glass has no order to its layers: each takes away light, bends it and reflects some, so nothing has to be sorted. Motion was left out on purpose.*
- [x] **R6-S11** (P1, M) **Close-up lens:** blur in front of and behind what matters, as in a macro photo. *`lens`, or the switch in the Export panel. While the view is still, 64 pictures are averaged, each through another place in the opening, so the blur is right behind glass and at edges too. While it turns, one picture is blurred by its depths instead. Labels stay sharp.*
- [ ] **R6-S8** (P2, S) Focus effect that softens and dims everything except the current selection.
- [ ] **R6-S9** (P2, L) Path-traced still images for publication figures.

### Epic R7 — Export, scale and quality

- [x] **R7-S1** (P0, M) Image export at any size by rendering in tiles, with outlines and occlusion matching across tile edges and a true transparent background. *Lines keep the thickness that they have on the screen. In Mol\*'s large pictures they become hairlines.*
- [x] **R7-S2** (P0, M) v1 sessions and share links open in v2 with the same camera, colours and representations.
- [x] **R7-S3** (P0, M) Assemblies are drawn as instances, so symmetric copies cost almost no memory.
- [ ] **R7-S4** (P1, L) Very large structures: skip what is off screen or hidden, and simplify what is far away.
- [ ] **R7-S5** (P0, S) Quality tiers picked by a quick benchmark, and lowered automatically if frames drop.
- [x] **R7-S6** (P0, M) The v1 screenshot suite runs against both engines, with a page showing the differences side by side. *`pnpm test:e2e` runs everything twice, and `pnpm compare` puts pictures side by side.*
- [x] **R7-S7** (P0, S) Fall back to Mol\* automatically when WebGPU is missing or fails, with a short explanation.
- [x] **R7-S8** (P1, M) Movie export at a fixed frame rate, independent of how fast the machine renders.
- [ ] **R7-S9** (P1, S) Export geometry as GLB and STL.

### Epic R8 — Teaching visuals

*What the custom renderer is for. Design one of these early, so R1 to R3 don't rule it out.*

- [ ] **R8-S1** (P1, M) Animate between representations: cartoon grows out of the backbone, sticks inflate into a surface.
- [ ] **R8-S2** (P1, L) **Levels of structure:** a chain goes from a straight sequence, to helices and strands, to the folded protein, to the assembly. Labelled as an illustration, not a folding simulation.
- [x] **R8-S3** (P1, M) Morph between two conformations with the cartoon rebuilt every frame, such as hemoglobin T to R. *`morph`, or “Move between them” under Compare. The cartoon is made in eleven calculated states and blended between them in every frame, which looks the same as making it anew. Surfaces go along with the atoms under them instead, as each state would have other corners. Lamps, looks, the lens, pictures and movies go along too. What only one of the two has, such as oxygen on the hemes, fades in or out where it is bound. Measured distances and contacts are hidden on the way, since they belong to one state.*
- [ ] **R8-S4** (P1, M) Exploded view that pulls chains apart along their interfaces.
- [ ] **R8-S5** (P2, M) Animated hydrogen bonds and charges for the binding-site view.
- [ ] **R8-S6** (P2, L) Enzyme mechanism steps, with bonds breaking and forming and electron-pushing arrows.
- [ ] **R8-S7** (P2, M) Dynamic mode that shows flexibility as gentle motion scaled by B-factor or by the spread of an NMR ensemble. It respects the reduced-motion setting.
- [x] **R8-S8** (P1, M) **Lit from within:** a ligand becomes a lamp that lights its pocket, with real shadows. Mol\* can’t do this, as its lights are all far away. *`lamp`, or “Light from the ligand” in the Export panel. Up to eight lamps, each with a map of the depths around it, which is only drawn again when the scene changes and not when it turns. Surfaces that can be seen through are lit from both sides but cast no shadow if they are more than 40 % clear.*
- [x] **R8-S9** (P1, M) **Field lines:** glowing lines follow the electric field from positive to negative charges, with sparks that drift along them. *`field`, or “Electric field lines” in the Export panel. More ideas like this are in [research.md](research.md).*
- [x] **R8-S10** (P1, M) **Hollows as light:** channels, pockets and cavities are filled with glowing mist, coloured by width. *`hollows`, or “Channels and pockets” in the Export panel.*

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

---

## 10. Where it stands

Measured on 28 December 2026 on an M1 Max, with other programs running.

### Speed

Median time per frame while turning, at 1280 × 800 and twice the pixels, with `pnpm measure` and `pnpm measure --heme`. For Mol\* this is the time until a pixel can be read back. For ours it is the time of the processor plus that of the graphics card, because browsers only say that a WebGPU frame is done when the screen refreshes. So the two are close to comparable, not exactly.

| Structure | Atoms | Mol\* | Ours |
|---|---|---|---|
| 4HHB, cartoon | 4,779 | 3.1–3.7 ms | 1.5–2.3 ms |
| 1AON, cartoon | 58,870 | 4.0–4.6 ms | 1.9–2.4 ms |
| 4UG0, cartoon | 218,776 | 4.4 ms | 2.7 ms |
| 4UG0, spheres | 218,776 | 6.2 ms | 3.0 ms |
| 1OHF, whole virus shell, cartoon | 1,071,060 | 7.9 ms | 3.5 ms |
| 1OHF, whole virus shell, spheres | 1,071,060 | 26.7 ms | 14.1 ms |

| Target in section 4 | Result on this Mac |
|---|---|
| 50k atoms at ≥ 60 fps | Met (2.4 ms), but the target is for integrated graphics, which is **not measured** |
| 1M atoms at ≥ 30 fps | Met, without simplifying: 14.1 ms |
| Hover to highlight in < 50 ms | At the limit: the median of 24 tries in 1AON was 18 ms in one run and 50 ms in another, on a busy computer. With Mol\* it was 17 ms |
| Changing colour on 50k atoms in < 16 ms | Met as far as can be seen: 1AON misses no frame, with 19 ms between frames that are usually 17 ms apart. Shapes are not rebuilt |
| First surface of 4HHB in < 500 ms | Unchanged, as Mol\* still builds it |
| Renderer code < 300 KB | Met: 24 KB, on top of Mol\*'s 956 KB |

A picture of 6000 × 4000 pixels takes 2.6 s, and 17 s with Mol\*.

Lamps (R8-S8) add 1.0 ms of the graphics card’s time to a frame of 4HHB with a surface and four lamps, 3.6 instead of 2.6 ms.

Looks (R6-S10) cost little: of the same surface without lamps, neon took 3.9 ms, painting 3.5 and glass 2.0, against 3.4 without a look. The computer was busy with other things then, so these are rough.

The lens (R6-S11) takes 1.1 to 1.5 ms of a frame while turning; 4HHB’s heme pocket took 3.5 ms in all, against 3.2 without. It then sharpens over 64 frames instead of 16. A saved picture of 3600 × 2400 takes about 2 s.

Where frames take longer than about 34 ms while something turns, the lens looks at 14 places for each pixel instead of 56 until it stops. At 5000 × 3125 pixels, which stands in for a slow graphics card, 4HHB went from 45 to 32 ms, and its surface from 59 to 40.

Movements (R8-S3) are blended on the processor and sent anew in every frame. For 4HHB to 2DN1 that is 7 ms of a frame for the cartoon, 10 with a surface and lamps, and 4 for sticks, at a steady 60 pictures a second. Making the eleven shapes takes half a second once.

Mist (R4-S8) is looked through at half the size, in up to 32 steps while turning and 56 at rest. A frame of 1MBO’s heme and histidines at 2028 × 1068 took 7 ms, 8.6 where mist fills the view, and 2 without it; the whole cryo-EM map of 6VXX took 4. On a much weaker graphics card, turning would get less smooth.

Field lines (R8-S9) are found once, in the worker: 0.4 to 0.7 s for 4HHB. Turning it took 3.1 ms of a frame at 2028 × 1068 with 170 of them, and 2.6 without. Their sparks move over a picture that is finished, so at rest only the lines are drawn anew, which takes 1.1 ms of each frame. That still keeps the graphics card awake; `set field_speed, 0` lets it rest.

Hollows (R8-S10) are found once, in the worker: 0.8 s for 4HHB and under 3 s for 4UG0’s 219,000 atoms, which are sampled more coarsely. As mist, they add about 3 ms to a frame of 4HHB while turning, 7.5 instead of 4.3 in one run each.

Large pictures are made in parts. Dark hollows and shadows can come from further away than the parts overlap, which left a faint line in close-ups; each part can now look at the depths of the whole picture.

### Likeness

`pnpm compare` draws 25 scenes with both. Apart from smoothed edges, which are a little sharper in ours, they look the same, see-through surfaces included. As in Mol\*, surfaces that are more than 40 % clear get dark hollows in saved pictures only, to keep turning them quick. All browser tests pass with our renderer too, with the same reference pictures.

### Known gaps

- The small planes between the axes are missing.
- Nothing has been tried on a Chromebook, an Intel laptop, Windows, Safari or Firefox.
- A lamp is one point in the middle of its ligand, so a long ligand lights its pocket from there and not along its length.
- Several clouds, such as the three of a crystal’s two maps, are laid over each other in turn, so where they overlap the last one counts as the nearest.
- Field lines come from Coulomb’s law, not from solving the Poisson–Boltzmann equation, and they go while `morph` moves something. Glass doesn’t dim those behind it.
- Where a pocket ends is a choice: walls in 80 % of directions, no further apart than `hollow_width`. Volumes follow from that and haven’t been compared with other programs. Lipids and sugars don’t count as walls.
- CI has no GPU, so the browser tests of our renderer run on developers' computers only.

### Next

1. Measure on the weakest test laptop. Gate G1 waits for this.
2. Build our own cartoons (Epic R3). This is where the download starts to shrink, and what the teaching visuals of Epic R8 need.
