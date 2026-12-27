# M0 spike report

2026-12-26 · Mol\* 5.14.0 · Solid 2.0.6 · Vite 8.4.6 · TypeScript 6.0.3

Mol\* works headless behind our own `Engine` interface, with none of its React UI in the bundle. Performance is good up to ribosome size. Its PyMOL selection support is not good enough to build on.

## Decisions

| | Outcome |
|---|---|
| **D4**, engine boundary | **Confirmed.** Only `src/engine/molstar/` imports `molstar` or `rxjs`, and lint enforces it. |
| **D6**, selection language | **Revised.** Keep PyMOL syntax, but write our own parser and evaluator (E5-S3) instead of using Mol\*'s transpiler. |

## Selections (E0-S6)

44 PyMOL expressions were compared, atom by atom on 4HHB, with predicates written independently from PyMOL's documentation. 36 were right. These were not:

| Expression | Transpiler | Correct |
|---|---|---|
| `resn HEM around 4` | 477 atoms | 134 |
| `polymer within 4 of resn HEM` | 456 | 121 |
| `byres (polymer within 4 of resn HEM)` | 818 | 535 |
| `e. FE` | 0 | 4 |
| `backbone` | 2,296 | 2,300 (it leaves out the terminal OXT) |
| `sidechain` | 2,088 | 2,084 (it includes OXT) |
| `elem N+O` | rejected | |
| `bychain resn HEM` | stack overflow | |

The distance selections matter most: "what is within 4 Å of the ligand" is the central question of a binding-site exercise, and the answer was wrong without any sign of it.

**Update, 2026-12-26:** Heme's own parser (`src/selection/`) and evaluator (`src/engine/molstar/structure/evaluate.ts`) have replaced the transpiler. All 44 expressions are now right, compared with the same answers in `tests/unit/selection-corpus.test.ts`. See [selections.md](selections.md).

## Measurements (E0-S7)

Apple M1 Max, 1280×800 at 2x, production build served locally. Structure files were read from disk, so **downloads are not included**. Frame times are for continuous rotation in the default style and include waiting for the GPU.

| Structure | Atoms | On screen | Median frame | 95th percentile |
|---|---|---|---|---|
| 1CRN | 327 | 0.8 s | 3.2 ms | 4.7 ms |
| 4HHB | 4,779 | 1.2 s | 3.9 ms | 5.5 ms |
| 1AON | 58,870 | 1.6 s | 5.1 ms | 7.5 ms |
| 4UG0 (ribosome) | 218,776 | 2.2 s | 5.1 ms | 7.3 ms |
| 3J3Q (HIV capsid) | 2,440,800 | 24 s | 60 fps or better | |
| 4HHB, processor slowed to a quarter | 4,779 | 3.1 s | 6.4 ms | 8.1 ms |
| 1AON, processor slowed to a quarter | 58,870 | 4.3 s | 8.6 ms | 12.4 ms |

3J3Q was measured separately, at 1x and with frames limited to the screen's 60 per second. Its file is 113 MB, and the page is frozen for about 20 of the 24 seconds.

| Download | Size | Compressed (gzip) |
|---|---|---|
| App JavaScript | 77 kB | 29 kB |
| CSS | 11 kB | 3 kB |
| Engine, loaded after the interface appears | 3,111 kB | 865 kB |
| Four fonts (TTF) | 1,424 kB | 632 kB |

What this means for the budgets in E15-S1:

- **Interface in under 1.5 s:** met. It appears in 0.1–0.2 s, or 0.3 s slowed down, plus download.
- **4HHB in under 3 s on a mid-range laptop:** at risk. The slowed run takes 3.1 s before any download. Most of that is starting the engine, so preloading it and shrinking it come first.
- **30 fps with 50,000 atoms:** met with a wide margin here, but not tested on integrated graphics. Slowing the processor doesn't slow the GPU.

`pnpm build && pnpm measure` repeats these.

## Problems found

| Problem | What we do |
|---|---|
| The production build failed to start although the development one worked: Mol\*'s circular imports ran in the wrong order once bundled. | `strictExecutionOrder` in `vite.config.ts`, for about 3% more code. The browser tests run against the production build. |
| Hovering identified nothing on slow graphics: Mol\* gives up on an answer from the GPU after 5 frames. | Wait up to 60 frames (`render/plugin.ts`). This changes a Mol\* default that isn't a documented setting. |
| Mol\* sorts atoms by entity, so chains came out as A, C, B, D. | Sort by position in the file. |
| Mol\* depends on `@scarf/scarf`, which reports installs. | Its install script is blocked in `pnpm-workspace.yaml`. |
| Mol\* leaves out peptide bonds longer than 1.6 Å, which old, loosely refined models have: nine in 4HHB and eight in 1LYZ. Sticks and lines had gaps there. | `structure/links.ts` adds the missing links when a file is loaded, up to 2 Å, so drawings and selections agree. PyMOL stops at 1.8 Å, which leaves one gap in 1LYZ. |
| Mol\* moves the camera by itself when something is hidden or drawn, which undid zooms and cuts. | `manualReset` is on, and `render/camera.ts` makes every move. |
| Mol\*'s clipping planes are always equally far from the centre. | `render/camera.ts` replaces the camera's `near`, `far` and fog distances with its own (internal; the camera for exported images doesn't have them). |
| Mol\* computes surfaces on the main thread. | `render/surface/` computes them in a worker with Mol\*'s own algorithms. On a development server, 4HHB took about 1 s, 1AON 5.5 s and 4UG0 16.6 s; the page never froze for more than 0.13 s. |
| `canvas3d.boundingSphereVisible` is out of date until Mol\* itself asks the scene for it, so large things drawn after small ones were cut open. | `render/camera.ts` keeps the `scene` that `requestCameraReset` hands to its callback, and asks that. |
| Mol\* drops camera moves while nothing is visible, as after `hide everything`. | `render/camera.ts` also sets the camera directly. |
| Mol\* structures can't lose atoms, and it draws units with the same `invariantId` as copies of each other. | We keep a flag for each atom and copy of it (`structure/flags.ts`). `render/copies.ts` builds a structure of what is left, with new ids where copies differ. |
| Colours and labels belong to a Mol\* model, so two objects made from one would share them. | `create` and `extract` copy the model, but not the data in it (`render/copies.ts`). |
| A style's first use has to wait for its shaders. The graphics driver mostly takes 11 ms, but now and then 650 ms, and Mol\* keeps the old picture until then. | Nothing in the app. The browser tests retry until the new picture is there. |
| `Structure.transform` remembers what it was made from, and selections would find those atoms. | `render/copies.ts` makes a moved structure without a parent. |
| `Vec3.transformDirection` makes its result 1 long, so moved labels ended up 1 Å from their atoms. | `structure/labels.ts` turns the vector itself. |
| Parsing and building geometry freeze the page, for 20 s with 3J3Q. | Not solved. E15-S4 moves this to workers. |

Losing the GPU (E0-S9) shows a message with a button that rebuilds the scene by replaying its commands. The camera position is not restored. After eight rebuilds there was still one WebGL context, and memory stayed at 40–42 MB.

Colours are ours: one table per structure holding a colour for every atom, read by a small Mol\* colour theme. This gives PyMOL's behaviour, where a colour belongs to the atom and survives changes of representation. Each atom has a second colour for light backgrounds, and a note of what it was coloured by, from which the legends are made.

Pictures are saved with Mol\*'s screenshot helper. Its image pass has a camera of its own, which is private and knows nothing of our clipping planes, so we set them on that too.

## Continuous integration

`.github/workflows/ci.yml` is written but **has never run**, because the project isn't in a Git repository yet. With CI's software graphics settings on this Mac, all ten browser tests passed against the same reference images, in 3 minutes with three at a time. CI runs one at a time on slower machines, so expect 10 minutes or more.

## Mol\* APIs we depend on

Check these when upgrading. All are under `molstar/lib/`.

| Module | Used for |
|---|---|
| `mol-plugin/{context,spec}` | The headless plugin |
| `mol-plugin/behavior/static/state` | Turning objects on and off |
| `mol-plugin-state/{transforms,objects}`, `mol-plugin-state/helpers/structure-representation-params`, `mol-state` | Parsing, components and representations as a state tree |
| `mol-model/{structure,loci}`, `mol-model-formats/structure/mmcif`, `mol-data/int` | Atoms, bonds, properties and sets of atoms |
| `mol-model-props/computed/secondary-structure`, `mol-model-formats/structure/property/secondary-structure` | Helices and strands for `ss` |
| `mol-model-formats/structure/property/symmetry` | Biological assemblies |
| `mol-model/sequence/constants`, `model.sequence` | One-letter codes, and the full sequence of each molecule |
| `mol-model-formats/structure/property/bonds/struct_conn`, `mol-model/structure/structure/unit/bonds/common` | Adding the bonds that Mol\* misses |
| `mol-geo/geometry/text`, `mol-repr/structure` | Labels |
| `mol-model/custom-property`, `mol-model/structure/trajectory` | Labels of a model, and the states of copied objects |
| `mol-theme/{color,theme}`, `mol-util/{color,param-definition}` | Our colour theme |
| `mol-math/linear-algebra`, `mol-math/linear-algebra/matrix/principal-axes`, `mol-math/geometry/boundary-helper` | Camera vectors, `orient`, and spheres around atoms |
| `mol-canvas3d/{canvas3d,camera}`, `mol-canvas3d/helper/camera-helper`, `mol-util/marker-action` | Moving the camera, axes, and marking atoms |
| `mol-canvas3d/controls/trackball`, `mol-util/{binding,input/input-observer}` | What the mouse and fingers do |
| `mol-repr/structure/{representation,complex-visual,visual/util/element}`, `mol-geo/geometry/{mesh,lines,points}`, `mol-theme/size` | Our surface, mesh and dots, and the putty cartoon |
| `mol-math/geometry/{molecular-surface,gaussian-density/cpu}`, `mol-geo/util/marching-cubes/algorithm`, `mol-task/execution/synchronous` | Computing surfaces in the worker |
| `mol-gl/scene` | The type of the scene, for its size |
| `mol-plugin/util/viewport-screenshot`, `mol-canvas3d/passes/image` | Saving pictures. The camera of the image pass is private. |
| `mol-model/structure/model/properties/atomic` | Radii of atoms, for the electrostatic estimate and the clashes of `mutate` |
| `mol-model-formats/structure/basic/{parser,schema}`, `mol-data/db` | Building a model again with one residue changed, for `mutate` |
| `mol-model/sequence/alignment`, `mol-math/linear-algebra/3d/{minimize-rmsd,tm-align}` | `align`, `super`, `pair_fit`, `intra_fit` and `rms` |
| `mol-model-props/computed/chemistry/{geometry,valence-model,util}`, `mol-model-formats/structure/basic` | Where hydrogens go, models that have them, and polar contacts |
| `mol-model/structure/export/mmcif` | `save` as mmCIF |
| `mol-model/shape`, `mol-repr/shape/representation`, `mol-geo/geometry/mesh/builder/{cylinder,sphere}` | The dashes, dots and values of measurements |
| `mol-model-props/computed/chemistry/functional-group` | Which atoms carry charge, for salt bridges and the like |
| `mol-model-props/computed/accessible-surface-area/shrake-rupley/{common,radii}` | Radii of atoms and the largest area of each residue |
| `mol-canvas3d/passes/{outline,shadow,ssao}`, `mol-gl/renderer` | Outlines, shadows, dark pockets and light. With shorter steps than its own, the shadow pass needs a tolerance of 0. |
| `mol-canvas3d/passes/pick` | The hover time limit above (internal; most likely to break) |
