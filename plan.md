# Heme — a web protein viewer

A PyMOL-class molecular viewer that runs entirely in the browser, with the features an undergraduate biochemistry student needs to go from "I have a PDB ID" to "I understand this structure and have a figure for my lab report".

Working title is **Heme** (from the project folder). Status: Epics 0 to 4 and 6 to 13 are built, apart from their P2 stories, and the selection language of Epic 5. Ticked stories below are done.

---

## 1. Product goals

**Primary user:** an undergraduate biochemistry major. They have seen PyMOL in a lab section, find it intimidating, and mostly need to look at a structure, find the active site, measure a few things, and export a figure.

**Secondary users:** instructors building a lecture or worksheet around a structure; students who already know PyMOL and want their muscle memory to work.

**What "done well" looks like**

1. Type a PDB ID, see a good-looking structure in under 3 seconds on a school laptop.
2. Everything PyMOL's basic workflow covers (show/hide/color/select/measure/align/scene/png) works, by mouse or by typed command.
3. The viewer teaches: it explains what you are looking at, not just draws it.
4. A view can be shared as a link and reopened exactly as it was.
5. No install, no account, no server holding user data.

**Non-goals (v1)**

- Model building, molecular editing beyond single-residue mutation, energy minimisation, MD, docking.
- A Python API or PyMOL plugin compatibility.
- Full PyMOL command parity. We target the subset in Epic 8 and fail clearly on the rest.
- True ray tracing. We match the *look* of `ray` with rasterisation effects (Epic 12).
- A custom renderer. That is v2: see [backlog-renderer.md](backlog-renderer.md).
- Native mobile apps. Tablets should work; phones get a view-only layout.

---

## 2. Key decisions

| # | Decision | Choice | Why | Alternative considered |
|---|----------|--------|-----|------------------------|
| D1 | Rendering and structure engine | **Mol\* (`molstar`) used headless**, with none of its React UI | State of the art on the web (powers RCSB and PDBe). Gives mmCIF/BinaryCIF parsing, cartoons, molecular surfaces, volumes, superposition, interaction detection and large-structure performance for free. Lets the project spend its effort on UX and teaching features, which is where it differs from existing viewers. | Custom WebGL2/WebGPU renderer: full control and a smaller bundle, but roughly a year of work before it matches Mol\* on cartoons and surfaces alone. NGL and 3Dmol.js: simpler APIs, but less maintained and weaker on large structures. |
| D2 | UI framework | **SolidJS 2.0** + TypeScript + Vite | Requested. Fine-grained reactivity suits a UI with many small controls bound to engine state. 2.0 went stable in November 2026. | — |
| D3 | App shape | **Client-only SPA, static hosting**, no backend | All data sources (RCSB, PDBe, AlphaFold DB, UniProt) are public and CORS-enabled. Nothing to operate, nothing to leak. | SolidStart: not needed without server rendering or server functions. |
| D4 | Engine boundary | **Only `src/engine/` imports `molstar`.** The UI talks to an `Engine` interface. | Mol\*'s API is large and changes between minors. A hard boundary keeps upgrades and a possible engine swap contained. | Calling Mol\* from components directly. |
| D5 | Interaction model | **Everything is a command.** Every GUI action dispatches the same command object the command line produces, and is echoed to the log as PyMOL-style text. | One code path for mouse, keyboard, scripts, undo and session replay. Students learn the command language by watching what their clicks do. | Separate GUI and command-line code paths. |
| D6 | Selection language | **PyMOL selection algebra subset**, with **our own parser and evaluator** (E5-S3) | Transferable skill; matches every PyMOL tutorial a student will find. The M0 spike found that Mol\*'s PyMOL transpiler gives wrong answers for distance selections such as `resn HEM around 4` ([docs/spike-m0.md](docs/spike-m0.md)). | Mol\*'s transpiler; inventing a new syntax; exposing MolQL directly. |
| D7 | Persistence | **Session = command log + scene snapshots**, stored in IndexedDB, exportable as a file, and compressible into a URL hash for small sessions | Works with no backend; share links are self-contained. | Server-stored sessions (would need accounts and hosting). |

| D8 | Look and feel | **The xxplorer design system**, copied into `design-system/`: its Dark theme with the red background tint and red accent | Requested. A finished, tested token set (colour, type, spacing, radius, sizes) and a clear layout language, so no visual design has to be invented. | Designing a new theme. |

**D1 is settled:** v1 is built on Mol\*. A custom renderer is a v2 project with its own backlog, [backlog-renderer.md](backlog-renderer.md). v1 keeps that option open through D4 and story E0-S13.

### Notes on SolidJS 2

- Solid 2 moves async into the reactive graph. Structure fetches, metadata lookups and analysis results should be async computations under loading boundaries, not hand-rolled `loading` flags.
- Engine state (atoms, geometry, GPU buffers) stays **outside** Solid's reactivity. Only small UI-facing projections become signals/stores: object list, selection summary, camera mode, current scene.
- Mol\* exposes state changes as RxJS observables. One adapter (`engine/bridge.ts`) converts those to Solid signals; components never subscribe to RxJS directly.
- The Solid 2 ecosystem is young. Before adopting any Solid library (headless UI primitives, router, virtual list), confirm it supports 2.0. Budget for writing our own small primitives.
- Confirm exact API names against the 2.0 docs at scaffold time; this plan avoids depending on any specific one.

---

## 3. Architecture

```
┌──────────────────────────── UI (SolidJS 2) ────────────────────────────┐
│  Viewport   Object panel   Sequence   Command line   Panels (info,     │
│  overlay                    viewer     + log          analysis, tours) │
└───────────────┬────────────────────────────────────────▲───────────────┘
                │ dispatch(Command)                      │ signals/stores
        ┌───────▼────────┐                       ┌───────┴────────┐
        │  Command bus   │── undo/redo, log ────▶│   App state    │
        │  + parser      │                       │ (UI projection)│
        └───────┬────────┘                       └───────▲────────┘
                │ Engine interface                       │ bridge (Rx → signals)
        ┌───────▼────────────────────────────────────────┴───────┐
        │  engine/  (the only code that imports molstar)         │
        │  loading · representations · selection · measurement   │
        │  camera · scenes · analysis · export                   │
        └───────┬────────────────────────────────────────────────┘
                │
   Mol* PluginContext (headless) → WebGL2 canvas
   Web Workers: parsing, surfaces, analysis
   Data: RCSB · PDBe · AlphaFold DB · UniProt · local files
```

**Proposed layout**

```
src/
  engine/        Engine interface + Mol* implementation, bridge to signals
  commands/      Command types, registry, PyMOL-syntax parser, help text
  selection/     Selection-language parser and compiler
  state/         App stores (objects, selections, scenes, settings)
  ui/            Components: viewport, panels, sequence, cmdline, dialogs
  ui/theme/      Imports design-system/heme/tokens.css; molecular colour palettes
  data/          Clients for RCSB, PDBe, AlphaFold DB, UniProt; caching
  learn/         Tours, glossary, amino-acid reference, worksheet format
  analysis/      Ramachandran, contacts, SASA, plots
  workers/       Worker entry points
design-system/   Reference copy of the xxplorer design system + heme/tokens.css
tests/
  unit/          Vitest
  e2e/           Playwright, including screenshot comparisons
  fixtures/      Small structures checked into the repo
```

**Tooling:** pnpm, Vite, TypeScript (strict), Vitest, Playwright, ESLint + Prettier. Plain CSS reading the design system's custom properties (no CSS framework dependency to track against Solid 2).

### Look and feel

The UI follows the xxplorer design system in `design-system/`. Heme's theme is [design-system/heme/tokens.css](design-system/heme/tokens.css): xxplorer Dark with the red tint and red accent, as CSS custom properties.

| Element | Treatment |
|---------|-----------|
| Window | Near-black `--bg-canvas` (`#040303`). The sidebar sits directly on it, no border. |
| Main panel | One rounded panel (`--radius-panel` 10 px, 1 px `--border-default`) inset 8 px, filled with the red-tinted `--bg-app` (`#0c0909`). It holds the toolbar (48 px), the 3D viewport, the sequence strip and the status bar. |
| 3D viewport | Canvas background defaults to the panel colour, so the molecule sits *in* the panel with no visible canvas edge. |
| Sidebar (left, 240 px) | Objects and named selections, grouped under quiet section labels, 28 px rows with 16 px line icons and right-aligned counts. PyMOL's A/S/H/L/C controls appear on hover and on the selected row. |
| Inspector (right, inside the panel) | A bordered card with a title, close button and tabs — structure info, residue/ligand card, analysis, tour. Hidden until needed. |
| Command line | A mono (`--font-mono`) input docked at the bottom of the panel above the status bar; the log expands upward over the viewport. |
| Type | Inter 13/20, titles at weight 500, captions 12 px, mono for commands, sequences, coordinates and figures. |
| Hover / selection | White at 6 % / 10 % with 6 px corners. No accent bar. |
| Accent | Red `#e5484d`, used sparingly: focus ring, primary action, active measurement. Never as a molecular colour default, so UI state and structure colour don't get confused. |
| Menus, dialogs | `--bg-elevated` with `--shadow-menu` / `--shadow-modal`. |

Rules carried over from xxplorer: every colour, size and radius comes from a token (no literals in components); text pairs keep at least 4.5:1; focus is always visible. Icons come from `design-system/app/icons/` where one fits; new ones match their 16 px line style.

Two things the design system does not cover, which heme must add:

- **Molecular colour palettes for a near-black ground.** Element, chain and property colours must stay readable on `#0c0909` (e.g. dark blue nitrogens and chain colours need lifting). Defined once in `src/ui/theme/molecule-colors.ts`, not in the design-system copy.
- **Figure export.** A black background suits the screen but not print. Export (Epic 12) defaults to offering white and transparent backgrounds, independent of the on-screen theme.

---

## 4. Milestones

| Milestone | Theme | Epics | Exit test |
|-----------|-------|-------|-----------|
| **M0** | Spike and foundation | 0 | Solid 2 app renders 4HHB through the `Engine` interface; bundle and frame-time numbers recorded; D6 confirmed or revised |
| **M1** | See a protein | 1, 2, 3, 4, 6 (basic) | A student can load any PDB ID, navigate, switch representations and colours per object |
| **M2** | Drive it like PyMOL | 5, 6, 7, 8, 9 | The "PyMOL basics" tutorial script in `tests/fixtures/` runs unmodified |
| **M3** | Understand it | 10, 13 | A student can find a ligand's binding residues, read a Ramachandran plot, and complete a guided tour |
| **M4** | Show it | 12 | A figure and a share link can be produced from any view; the link restores it exactly |
| **M5** | Compare and go deeper | 11, 14 | Two structures can be superposed with RMSD reported; electron density displays around a selection |
| **Ongoing** | Quality | 15 | Budgets in Epic 15 hold on every merge |

Priorities used below: **P0** required for the milestone, **P1** expected in v1, **P2** stretch. Sizes: **S** ≤ 2 days, **M** ≤ 1 week, **L** > 1 week (split before starting).

---

## 5. Epics and stories

### Epic 0 — Foundation and engine spike

*Prove the stack end to end before committing to it.*

- [ ] **E0-S1** (P0, S) Scaffold the Solid 2 + Vite + TypeScript app with lint, format, unit test and e2e test commands working in CI. *Everything works locally. The CI workflow is written but has never run: it needs a Git repository on GitHub.*
- [x] **E0-S2** (P0, M) Initialise a headless Mol\* `PluginContext` on a canvas from a Solid component, with correct setup, resize handling and teardown. No Mol\* React or SCSS in the bundle.
- [x] **E0-S3** (P0, M) Define the `Engine` interface (load, list objects, set representation, set colour, select, camera, snapshot) and implement the minimum against Mol\* to show 4HHB as a cartoon.
- [x] **E0-S4** (P0, S) Build the Rx → signal bridge and show a live object list in the UI driven by engine state.
- [x] **E0-S5** (P0, S) Build the command bus: typed `Command` objects, a registry, dispatch, and a log. One command (`load`) wired through.
- [x] **E0-S6** (P0, S) Evaluate Mol\*'s PyMOL selection transpiler against a list of 40 common selection expressions; record which pass. Decide D6 implementation.
- [x] **E0-S7** (P0, S) Measure and record: initial JS size, time to first structure, frame time for 1CRN (small), 4HHB (medium), 3J3Q (very large). These become the budgets in Epic 15.
- [x] **E0-S8** (P0, S) Lazy-load the engine so the app shell paints before Mol\* downloads.
- [x] **E0-S9** (P1, S) Handle WebGL2 unavailable and WebGL context loss with a clear message and a recover action.
- [x] **E0-S10** (P0, S) Write the spike report: record any problems running Mol\* headless, confirm or revise D4 and D6; list Mol\* APIs we depend on.
- [x] **E0-S11** (P0, S) Wire in `design-system/heme/tokens.css` and the fonts; build the app shell to the "Look and feel" table: black window, left sidebar, rounded red-tinted main panel with toolbar and status bar. Compare against `design-system/design/mac/dark-list.webp` for spacing and type.
- [x] **E0-S12** (P0, S) Build the base primitives every panel needs, styled only from tokens: button, icon button, segmented control, text field, menu, tooltip, tabs, list row, dialog.
- [x] **E0-S13** (P0, S) Keep the renderer replaceable: the `Engine` interface, atom references, sessions and share links use only Heme's own types, never Mol\*'s, and a lint rule blocks `molstar` imports outside `src/engine/`. Full list in [backlog-renderer.md](backlog-renderer.md), section 3.

### Epic 1 — Loading structures

*Get a structure on screen from anywhere a student might have one.*

- [x] **E1-S1** (P0, S) As a student, I can type a 4-character PDB ID and load it from RCSB (BinaryCIF preferred, mmCIF fallback).
- [x] **E1-S2** (P0, S) I can open a local `.pdb`, `.cif`, `.mmcif`, `.bcif` or `.ent` file (gzip accepted) by file picker or by dragging it onto the window.
- [x] **E1-S3** (P0, S) I can load a predicted structure from AlphaFold DB by UniProt accession.
- [x] **E1-S4** (P0, S) Each loaded structure becomes a named object; loading a second does not replace the first.
- [x] **E1-S5** (P0, S) A new structure gets a sensible default view: cartoon for polymer, sticks for ligands, spheres for ions, waters hidden, coloured by chain, zoomed to fit.
- [x] **E1-S6** (P0, S) Loading shows progress, and failures (bad ID, network down, unparseable file) explain what went wrong and what to try. *Large files are still read on the main thread, so the window can freeze for a moment: E15-S4.*
- [x] **E1-S7** (P1, S) I can search by name ("hemoglobin") and pick from RCSB search results showing title, organism, method and resolution.
- [x] **E1-S8** (P1, S) The start screen offers a gallery of classic structures (see Epic 13 tour list) and my recently opened structures.
- [x] **E1-S9** (P1, S) I can choose between the asymmetric unit and a biological assembly when the entry defines assemblies, with a one-line explanation of the difference. *`set assembly, 1`. The menu appears only when an assembly differs from the asymmetric unit.*
- [x] **E1-S10** (P1, S) Multi-model entries (NMR ensembles) load as one object with a state selector. *`set state, 5`. Playing states and showing all at once are E6-S9.*
- [x] **E1-S11** (P1, S) I can load small molecules from `.sdf` / `.mol2` files, or a ligand by its Chemical Component ID.
- [x] **E1-S12** (P1, S) A URL such as `/#/4hhb` or `?pdb=4hhb` opens directly to that structure. *`#/4hhb,1mbn` opens several. The address does not follow what is opened later; share links are E12-S4.*
- [ ] **E1-S13** (P2, M) Fetched structures are cached so they reopen offline.
- [ ] **E1-S14** (P2, M) I can load a trajectory (multi-model PDB, or topology + `.xtc`/`.dcd`) and play it.

### Epic 2 — Viewport and navigation

*Moving around the structure should feel as direct as PyMOL.*

- [x] **E2-S1** (P0, S) Rotate, pan and zoom with mouse and trackpad; pinch and two-finger gestures on touch devices.
- [x] **E2-S2** (P0, S) A PyMOL-compatible three-button mouse mode is available, plus a simpler default mode; the active bindings are shown in a small legend. *Set with `set mouse_mode, pymol` or in the view options; remembered in the browser.*
- [x] **E2-S3** (P0, S) Hovering an atom highlights its residue and shows `chain / residue name + number / atom name`.
- [x] **E2-S4** (P0, S) Clicking picks at the current selection granularity (atom, residue, chain, molecule, object); double-click centres on what was clicked. *In an assembly this means the copy that was clicked; selections can say so with `copy 2`.*
- [x] **E2-S5** (P0, S) `zoom`, `center`, `orient` and `reset` work on any selection from toolbar, context menu and command line. *On the toolbar they are in the view options.*
- [x] **E2-S6** (P0, S) Near and far clipping planes are adjustable (scroll modifier and sliders), with depth fog on by default. *`clip near|far|move|slab|atoms`, as in PyMOL. Saved pictures follow the planes too.*
- [x] **E2-S7** (P1, S) Toggle orthographic and perspective projection; adjust field of view. *`set orthoscopic, on` and `set field_of_view, 30`.*
- [x] **E2-S8** (P1, S) The viewport background defaults to the panel colour; it can be switched to black, white, grey or a custom colour (`bg_color`) without changing the UI theme.
- [x] **E2-S9** (P1, S) Right-clicking an atom opens a context menu for that atom, its residue, its chain and its object (show, hide, colour, zoom, select). *Also label, measure and find polar contacts.*
- [x] **E2-S10** (P1, S) Keyboard navigation: arrow keys rotate, `+`/`-` zoom, shortcuts for reset and for cycling selection granularity; a shortcut sheet is reachable from `?`.
- [x] **E2-S11** (P1, S) Axes indicator and optional unit-cell box. *`set axes, on` and `show cell`.*
- [x] **E2-S12** (P1, S) `turn`, `move`, and a rock / spin toggle. *`rock` and `spin`; the second is not a PyMOL command.*
- [ ] **E2-S13** (P2, M) Side-by-side and anaglyph stereo modes.
- [ ] **E2-S14** (P2, M) Grid mode: each object in its own synchronised viewport cell.

### Epic 3 — Representations

*The PyMOL `show` / `hide` / `as` vocabulary.*

- [x] **E3-S1** (P0, M) Cartoon with helices, strands with arrowheads, loops, and nucleic acid backbone with base blocks/ladders. *`set cartoon_bases, blocks` swaps the rings of bases for blocks.*
- [x] **E3-S2** (P0, S) Lines, sticks, ball-and-stick, and spheres (space-filling, van der Waals radii).
- [x] **E3-S3** (P0, M) Molecular surface, computed off the main thread, with adjustable transparency. *A worker computes it: about 1 s for 4HHB, 6 s for 1AON and 17 s for the ribosome 4UG0.*
- [x] **E3-S4** (P0, S) Representations apply per selection, and several can be shown on the same atoms at once (e.g. cartoon plus sticks on a side chain).
- [x] **E3-S5** (P0, S) `show`, `hide` and `as` behave as in PyMOL, including `hide everything` and representation name aliases (`sticks`/`stick`, `cartoon`/`cart`).
- [x] **E3-S6** (P1, S) Ribbon / backbone trace, mesh surface, dot surface, and non-bonded spheres for waters and ions. *Surfaces, mesh and dots leave out water.*
- [x] **E3-S7** (P1, S) Per-representation settings: stick radius, sphere scale, cartoon style (tube, putty by B-factor, flat sheets, fancy helices), surface type (solvent-excluded, solvent-accessible, Gaussian). *Settings belong to whole objects, not selections. Strands are always flat, since Mol\* draws no others.*
- [x] **E3-S8** (P1, S) Presets from one menu: *simple*, *ligand sites*, *pretty*, *publication*, *technical*, *by-domain* — matching PyMOL's preset menu in spirit. *By-domain is our own estimate from the shape of each chain, not a database's.*
- [x] **E3-S9** (P1, S) Hydrogens can be shown, hidden, or limited to polar hydrogens.
- [x] **E3-S10** (P1, S) Alternate locations are handled: choose which altloc to display; residues with altlocs are flagged. *Cartoons always follow the first location.*
- [x] **E3-S11** (P1, S) Bond orders (double, aromatic) render for ligands when the data provides them.
- [ ] **E3-S12** (P2, M) Level-of-detail switching keeps very large assemblies interactive (auto-coarsen to surface or C-alpha trace).
- [ ] **E3-S13** (P2, S) Carbohydrate symbols (SNFG 3D shapes) for glycans.

### Epic 4 — Colouring

*Colour is how students read a structure.*

- [x] **E4-S1** (P0, S) Colour any selection by a named colour (PyMOL colour names recognised) or a picked custom colour. *The Colour menu and the right-click menu have both.*
- [x] **E4-S2** (P0, S) Colour by element (CPK), with "carbons keep their colour, heteroatoms by element" (`util.cnc`) and coloured-carbon variants (`util.cbag`, `cbac`, …). *Ligand carbons start out paler than those of the chains, so that ligands stand apart.*
- [x] **E4-S3** (P0, S) Colour by chain (`util.cbc`), by secondary structure, and rainbow N→C (`spectrum`). *`color by ss` or `util.cbss`; `color by rainbow` or `util.chainbow` for each chain, `spectrum` for the whole file.*
- [x] **E4-S4** (P0, S) Colour by B-factor with a visible legend and scale; for predicted models, the same control shows pLDDT with the standard AlphaFold confidence colours. *`color by b_factor`. The scale runs from the 2nd to the 98th percentile, so that a few loose atoms don't take all of the contrast.*
- [x] **E4-S5** (P1, S) Colour by residue property: hydrophobicity (Kyte–Doolittle), charge at pH 7, polarity class, residue type. *Residue types as in Lehninger, with a colour for each base of DNA and RNA. Histidine is shown as partly positive.*
- [x] **E4-S6** (P1, S) Colour by entity / molecule type, by model/state, and by occupancy. *`color by entity`, `molecule`, `object`, `state` or `occupancy`. Only one state shows at a time, so colouring by state matters when stepping through them.*
- [x] **E4-S7** (P1, S) Every data-driven colouring shows a legend in the viewport that can be included in exported images. *`png figure.png` saves the view with its legend; `legend=off` leaves it out, and `set legend, off` hides it on screen. Chains, elements and domains have none. Sizes and other formats are E12-S2.*
- [x] **E4-S8** (P1, S) Colour-blind-safe palettes are available for all categorical schemes and are the default for chain colouring. *There is one palette, checked for the three kinds of colour blindness. With more than ten chains the colours repeat. AlphaFold's colours are kept as they are, because people know them.*
- [x] **E4-S13** (P0, S) Every built-in molecular palette (element, chain, secondary structure, property ramps) is tuned for the near-black panel: each colour reaches at least 3:1 against `--bg-app`, checked by a test. Palettes switch to print-safe variants when exporting on white. *Any light background gets the print-safe colours, on screen as well. Colours that you chose yourself stay as they are.*
- [x] **E4-S9** (P1, S) `set_color` defines a named custom colour; `spectrum` accepts a property and palette. *Palettes are `rainbow`, `rainbow_rev`, `viridis`, `magma`, or colours such as `blue_white_red`.*
- [x] **E4-S10** (P1, M) Surface coloured by approximate electrostatic potential (Coulombic, clearly labelled as an approximation), and by hydrophobicity. *`color by electrostatic`. Counts only groups that are charged at pH 7, with a dielectric of 4r. A worker computes it: 0.1 s for 4HHB, about 1 s for 1AON.*
- [ ] **E4-S11** (P2, M) Colour by sequence conservation when an alignment or conservation scores are available.
- [ ] **E4-S12** (P2, S) Colour by UniProt feature or domain annotation (ties into E13-S9).

### Epic 5 — Selections

*The heart of PyMOL: say precisely which atoms you mean.*

- [x] **E5-S1** (P0, S) Clicking in the viewport builds the active selection (`sele`); modifier-click adds or removes; click on empty space clears.
- [x] **E5-S2** (P0, S) Selection granularity is switchable: atom, residue, chain, segment/molecule, object. *Molecule stands for what is held together by covalent bonds. There is no segment level: PyMOL's segments are mmCIF chains, which `byseg` covers.*
- [x] **E5-S3** (P0, L) A selection-expression parser supports: `chain`, `resi` (with ranges and lists), `resn`, `name`, `elem`, `alt`, `ss`, `b`, `q`, `id`, `index`, `model`/object name, `state`; and `and`, `or`, `not`, parentheses. *Reference: [docs/selections.md](docs/selections.md).*
- [x] **E5-S4** (P0, S) PyMOL macro notation `/object/segi/chain/resi/name` and short forms (`A/45/CA`) parse.
- [x] **E5-S5** (P0, S) Built-in classes: `all`, `none`, `polymer`, `polymer.protein`, `polymer.nucleic`, `organic`, `inorganic`, `solvent`, `hetatm`, `hydrogens`, `backbone`, `sidechain`, `visible`, `enabled`.
- [x] **E5-S6** (P0, M) Proximity and expansion operators: `within X of`, `around X`, `expand X`, `byres`, `bychain`, `bymolecule`, `byobject`, `neighbor`, `bound_to`, `extend N`.
- [x] **E5-S7** (P0, S) `select name, expression` creates a named selection that appears in the object panel and can be used in later expressions. *Clicking its row marks or unmarks its atoms.*
- [x] **E5-S8** (P0, S) Invalid expressions report the position and nature of the error and suggest the nearest valid keyword.
- [x] **E5-S9** (P1, S) Selected atoms show PyMOL-style selection indicators; the status bar summarises the selection (counts of atoms, residues, chains). *Atoms are tinted pink and outlined rather than marked with PyMOL's squares.*
- [ ] **E5-S10** (P1, S) A selection builder offers the same power through menus for students who have not learned the syntax, and shows the expression it builds.
- [ ] **E5-S11** (P1, S) Quick-select menu: ligands, waters, ions, each chain, binding site of a ligand (within 4–5 Å), interface between two chains.
- [x] **E5-S12** (P1, S) Short keyword forms (`c.`, `i.`, `r.`, `n.`, `e.`, `&`, `|`, `!`) are accepted.
- [ ] **E5-S13** (P2, S) Sequence pattern selection (`pepseq`) and selection by secondary-structure element.

### Epic 6 — Object and selection panel

*PyMOL's right-hand panel: every object and named selection, each with A / S / H / L / C.*

- [x] **E6-S1** (P0, S) The panel lists every object and named selection; clicking the name enables or disables it (`enable` / `disable`).
- [x] **E6-S2** (P0, M) Each row has **A**ction, **S**how, **H**ide, **L**abel, **C**olor menus mirroring PyMOL's, dispatching the same commands as the command line. *The L menu labels only what is visible, so that hidden waters don't fill the view.*
- [x] **E6-S3** (P0, S) Action menu includes zoom, orient, center, rename, duplicate, delete, remove atoms, and preset submenu.
- [x] **E6-S4** (P1, S) Objects expand into a tree: chains → ligands / waters / ions, each row independently controllable. *Chains hold their protein or nucleic acid, each kind of ligand and ion, and waters. Turning a chain on again leaves its waters off.*
- [x] **E6-S5** (P1, S) Rows show a compact summary: number of chains, residues, ligands; method and resolution badge.
- [x] **E6-S6** (P1, S) Objects can be grouped, reordered by drag, and collapsed. *Groups hold objects, not other groups. The action menu moves rows as well, for those who can't drag.*
- [x] **E6-S7** (P1, S) `create` and `extract` make a new object from a selection; `delete` and `remove` work as in PyMOL. *A new object takes its atoms from one object at a time. Removing every atom of an object deletes it.*
- [x] **E6-S8** (P1, S) The "all" row at the top applies to everything, as in PyMOL.
- [x] **E6-S9** (P1, S) State (model) controls per object: step, play, set frame rate, show all states at once. *The frame rate (`set movie_fps`) is one for all objects. All states at once are limited to 500,000 atoms, and to states of the same molecule.*

### Epic 7 — Sequence viewer

*Link the 1D sequence to the 3D structure in both directions.*

- [x] **E7-S1** (P0, M) A sequence strip shows one-letter codes per chain with residue numbering; it virtualises so long sequences stay smooth. *It lists what is turned on, a chain once even if an assembly repeats it. `set seq_view` turns it on and off, as in PyMOL, and the browser remembers it.*
- [x] **E7-S2** (P0, S) Clicking or drag-selecting residues selects them in 3D; selecting in 3D highlights them in the sequence; hovering either highlights the other. *A click or drag here always picks residues, whatever clicks in 3D pick. Clicking the chain's letter selects the chain.*
- [x] **E7-S3** (P0, S) Sequence letters take on the colour currently applied in 3D. *Colours that would be hard to read on the panel are lightened.*
- [x] **E7-S4** (P1, S) A secondary-structure track (helix, strand, coil) sits above the sequence.
- [x] **E7-S5** (P1, S) Ligands, ions, modified residues and gaps (unmodelled residues) are shown and distinguishable. *Modified residues are underlined, unmodelled ones are faint, and ligands and ions are in frames after the chain. Waters are left out. A PDB file without `SEQRES` records shows how many residues are missing, but not which.*
- [x] **E7-S6** (P1, S) Display mode toggles between one-letter, three-letter, and chain-overview modes; nucleic acids display correctly.
- [x] **E7-S7** (P1, S) Find-in-sequence searches for a motif or regular expression (e.g. `N[^P][ST]`) and selects the matches. *The matches can overlap, and are looked for in every chain that is listed. It is a selection like any other in the log.*
- [x] **E7-S8** (P1, S) Copy a chain's sequence as FASTA. *With the residues that weren't seen, as in the PDB's own FASTA files.*
- [ ] **E7-S9** (P2, M) Additional tracks: B-factor / pLDDT, solvent accessibility, UniProt features, conservation.
- [x] **E7-S10** (P2, M) After alignment (Epic 11), aligned sequences display stacked with gaps and identity shading. *Built with E11-S7.*

### Epic 8 — Command line and scripting

*Type what you mean. Compatible enough that PyMOL tutorials work.*

- [x] **E8-S1** (P0, M) A command input with a scrolling log, history (up/down, persisted), multi-line paste, and `;`-separated commands. *The history lasts from day to day. Shift+Enter starts another line.*
- [x] **E8-S2** (P0, M) A PyMOL-syntax command parser: `command arg1, arg2, key=value`, quoting, comments, and unambiguous-prefix matching of command names.
- [x] **E8-S3** (P0, L) Core commands implemented: `fetch`, `load`, `show`, `hide`, `as`, `color`, `select`, `deselect`, `zoom`, `center`, `orient`, `reset`, `enable`, `disable`, `delete`, `remove`, `bg_color`, `set`, `get`, `png`, `help`.
- [x] **E8-S4** (P0, S) GUI actions echo their equivalent command to the log (D5), and the echo can be copied or re-run. *Clicking a line puts it in the prompt, and buttons next to it copy it or run it again.*
- [x] **E8-S5** (P0, S) Tab completion for command names, representation names, colour names, object and selection names, and setting names. *Also chains, ligands, scenes and opened files.*
- [x] **E8-S6** (P0, S) `help` lists commands; `help <command>` shows usage, arguments and an example. Unknown commands suggest the closest match; known-but-unsupported PyMOL commands say so explicitly. *`help` explains settings too.*
- [x] **E8-S7** (P1, M) Second tier: `distance`, `angle`, `dihedral`, `label`, `spectrum`, `util.*` colour helpers, `set_color`, `create`, `extract`, `set_name`, `group`, `align`, `super`, `rms`, `scene`, `view`/`set_view`/`get_view`, `turn`, `move`, `clip`, `rock`, `dss`, `h_add`, `remove hydrogens`, `symexp`, `split_states`, `iterate` (read-only, fixed set of properties), `count_atoms`, `get_extent`, `ray`, `draw`, `save`. *`super` uses TM-align and `dss` DSSP's rules. `h_add` needs a PDB or mmCIF file. `ray` and `draw` set up the next `png`.*
- [x] **E8-S8** (P1, M) A supported subset of `set` settings mapped to engine parameters (`cartoon_transparency`, `stick_radius`, `sphere_scale`, `transparency`, `ray_shadows`, `ray_trace_mode`, `label_size`, `dash_*`, `cartoon_fancy_helices`, `orthoscopic`, `depth_cue`, `two_sided_lighting`, …), with a table in the docs of what is and is not supported. *The table is in [docs/commands.md](docs/commands.md), and a test keeps it complete. `ray_shadows` and `ray_trace_mode` show at once.*
- [x] **E8-S9** (P1, S) Run a `.pml` script from a file or pasted text; errors report the line and stop or continue per user choice. *A Script tab shows the script before it runs. Python isn't supported.*
- [x] **E8-S10** (P1, M) Undo and redo across all commands, whether issued by mouse or keyboard. *The last 50 commands, even `delete`. Undo leaves the camera where hands put it.*
- [x] **E8-S11** (P1, S) Export the session's command log as a `.pml` file. *`save figure.pml`, or a button on the Script tab. Commands that were taken back aren't in it.*
- [ ] **E8-S12** (P2, S) `alias` and simple user-defined command macros.
- [ ] **E8-S13** (P2, M) A command palette (Ctrl/Cmd-K) searches commands and menu actions in plain language for students who do not know the command names.

### Epic 9 — Measurements and labels

- [x] **E9-S1** (P0, S) A measurement mode: click two atoms for distance, three for angle, four for dihedral; results draw as dashed lines with values in Å or degrees. *The ruler button or `M`. Escape takes back the clicks, then ends it.*
- [x] **E9-S2** (P0, S) Measurements are objects in the panel and can be hidden, recoloured or deleted. *The menu of a row has the colours, and hides the values alone.*
- [x] **E9-S3** (P0, S) Label a selection by residue (name + number), atom name, element, chain, B-factor, or a custom format expression. Also from the right-click menu (E2-S9). *Both menus have a field for the expression.*
- [x] **E9-S4** (P1, S) Label appearance is adjustable (size, colour, outline, background) and labels can be dragged to avoid overlap. *“Move labels by dragging” in the Drawing options turns that on, as otherwise labels would get in the way of rotating. Values of measurements move too.*
- [x] **E9-S5** (P1, S) `distance name, sel1, sel2, mode=2` finds polar contacts between two selections (the "find polar contacts" action). *Also in the A menus and the right-click menu. Judged by the distance and angles of the heavy atoms.*
- [x] **E9-S6** (P1, S) A measurements table lists all values and exports to CSV. *A tab next to the log, or `save values.csv`.*
- [x] **E9-S7** (P1, S) Centroid-based measurements: distance between ring centres or between selection centres of mass. *`mode=4` and `mode=mass`, also for angles, and “Ring centres” and “Residue centres” when measuring by clicking. `byring` selects rings.*
- [ ] **E9-S8** (P2, S) Free-text 3D annotations and arrows anchored to atoms, for figures and tours.

### Epic 10 — Interactions and analysis

*Turn "what am I looking at?" into numbers and diagrams.*

- [x] **E10-S1** (P0, M) Detect and draw non-covalent interactions for a selection: hydrogen bonds, salt bridges, π-stacking, cation–π, hydrophobic contacts, metal coordination, halogen bonds — each type toggleable and colour-coded with a legend. *`interactions`, or “Find all types” in the A menus. Judged by distances and angles of the heavy atoms.*
- [x] **E10-S2** (P0, M) **Ligand focus:** clicking a ligand shows it in sticks with surrounding residues, interactions drawn, everything else dimmed, and a list of contacting residues. *The first click looks at it, the next selects it. Escape goes back. Also for any residue, from the right-click menu.*
- [x] **E10-S3** (P1, L) A 2D ligand-interaction diagram (ligand flattened, residues around it, interaction lines) linked to the 3D view. *Heme flattens the ligand itself. A click on a residue selects it.*
- [x] **E10-S4** (P1, M) **Ramachandran plot** for a selection with allowed-region contours; points are clickable to select the residue in 3D; glycine, proline and pre-proline can be filtered. *The areas come from a model with hard atoms, as Ramachandran made them, so they are not MolProbity's statistics and the numbers of outliers differ.*
- [x] **E10-S5** (P1, S) Secondary-structure assignment (`dss`) and a display of backbone hydrogen bonds so students can see the i→i+4 helix pattern and sheet ladders. *`backbone_bonds`, with a colour for each kind of helix. `dss` came with Epic 8.*
- [x] **E10-S6** (P1, S) Disulfide bonds are detected, listed and highlightable. *`disulfides`, or the Analysis panel.*
- [x] **E10-S7** (P1, M) Solvent-accessible surface area per residue and per selection; buried surface area of an interface between two selections. *`get_area`. Computed in the worker, by Shrake and Rupley's method.*
- [x] **E10-S8** (P1, M) **Interface view** between two chains: interface residues on each side, interactions across it, and buried area. *`interface chain A, chain B`, or the Analysis panel.*
- [x] **E10-S9** (P1, M) Residue contact map (Cα or closest-atom distance matrix) linked to 3D selection. *A click selects both residues.*
- [x] **E10-S10** (P1, S) B-factor / pLDDT plot along the sequence, linked to the sequence viewer and 3D. *Pointing at the plot lights up the residue in the sequence and in 3D.*
- [x] **E10-S11** (P1, S) Composition summary for a selection: residue counts by type, molecular weight, approximate net charge at pH 7, estimated pI. *Calculated as in ProtParam, from the residues that were seen.*
- [x] **E10-S12** (P2, M) Pocket / cavity detection with volume estimate. *`hollows`, with Heme’s own renderer. Volumes are rough.*
- [ ] **E10-S13** (P2, M) Predicted alignment error (PAE) heat map for AlphaFold models, linked to 3D.
- [ ] **E10-S14** (P2, S) Steric clash detection for a selection.
- [x] **E10-S15** (P1, S) Every analysis table and plot exports as CSV and as SVG/PNG. *Buttons under each, and `save_table` for scripts.*

### Epic 11 — Comparing structures

- [x] **E11-S1** (P0, M) `align mobile, target` — sequence alignment followed by structural superposition with outlier rejection; reports RMSD and atoms aligned. *Also tells how many residues are identical.*
- [x] **E11-S2** (P0, M) `super` — structure-based superposition for low sequence identity; reports the same. *TM-align, with a TM-score for the shorter of the two.*
- [x] **E11-S3** (P0, S) A two-click GUI for the above: pick mobile, pick target, choose chains, run. *“Compare structures” in the analysis panel, or “Align…” in the A menus. A chain of the same object is copied first.*
- [x] **E11-S4** (P1, S) `rms`, `rms_cur` and `pair_fit` for explicit atom pairs. *`pair_fit` takes any number of pairs of selections.*
- [x] **E11-S5** (P1, S) After superposition, colour by per-residue Cα deviation to show where two structures differ. *`color by deviation`, and a plot along the sequence.*
- [x] **E11-S6** (P1, S) Superpose all models of an ensemble on a chosen core; show per-residue RMSF. *`intra_fit` and `rmsf`, or “Ensemble of states” in the analysis panel. The core can be a selection.*
- [x] **E11-S7** (P1, M) The pairwise sequence alignment is shown in the sequence viewer with identities marked (E7-S10). *“Aligned” above the sequences. It comes up by itself after `align` and `super`.*
- [x] **E11-S8** (P2, L) Morph between two conformations (linear interpolation in Cartesian or torsion space after superposition), playable as an animation — e.g. hemoglobin T → R. *`morph`. Each chain turns as a whole while it changes its shape, and bonds are pulled back to their lengths.*
- [ ] **E11-S9** (P2, M) "Find similar structures" opens RCSB structure-similarity results for the current chain.

### Epic 12 — Scenes, sessions, export and sharing

- [x] **E12-S1** (P0, M) **Scenes:** store the camera, visibility, representations, colours and labels under a name; recall with a smooth transition (`scene name, store` / `recall`; F-key shortcuts). *Shift+F1 stores and F1 recalls; Page up and down step through them.*
- [x] **E12-S2** (P0, M) **Image export:** PNG at a chosen pixel size or DPI, with a background choice of white, transparent or as-on-screen (white suggested for print), and supersampling (`png`, `ray`, `draw`). *In the Export panel, or `png figure.png, 8.9cm, , white, dpi=600`. The PNG says how large it is in print.*
- [x] **E12-S3** (P0, M) **Session save/restore:** autosave to the browser; explicit save to and load from a `.heme` file that reproduces the view exactly. *A reload brings the scene back, and the start page offers the last one. `save x.heme`, and drop the file to open it. Undo brings back what was there.*
- [x] **E12-S4** (P0, M) **Share link:** a URL that reopens the current view. Small sessions (fetched structures plus state) are encoded in the URL itself; large ones fall back to file export with an explanation. *`share`, or “Copy link”. A typical view with three scenes takes about 400 characters; over 8,000, or with files from the computer, Heme offers a `.heme` file.*
- [x] **E12-S5** (P1, M) **Figure-quality rendering:** ambient occlusion, soft shadows, outlines, and depth cueing, with presets approximating PyMOL's `ray_trace_mode` 0–3 (default, outlined colour, black-and-white outline, quantised/cartoon). *All of it shows live, not only in pictures. Shadows are made in screen space, so they are approximate.*
- [x] **E12-S6** (P1, S) Lighting and material controls: ambient, direct, specular, shininess; matte / glossy / flat presets. *`lighting glossy`, `set specular, 0.5`, or the Export panel.*
- [x] **E12-S7** (P1, S) Figure presets: journal single-column and double-column widths at 300/600 DPI, slide 16:9, poster. *8.9 and 18.3 cm. A poster is 40 cm at 300 dpi.*
- [x] **E12-S8** (P1, S) Scene strip at the bottom with thumbnails; reorder, rename, delete, update.
- [x] **E12-S9** (P1, M) **Movie export:** turntable, rock, and scene-to-scene interpolation, exported as MP4/WebM (and GIF for small sizes). *`movie turn.mp4`, or the Movie tab, where it can be stopped. Whether MP4 works depends on the browser; WebM and GIF work where MP4 doesn't.*
- [x] **E12-S10** (P1, S) Export coordinates of a selection as PDB or mmCIF (`save`). *Since Epic 8.*
- [x] **E12-S11** (P1, S) Copy image to clipboard; a caption helper generates a figure legend stating PDB ID, representations and colour scheme. *`copy_image` and `caption`.*
- [x] **E12-S12** (P1, S) Citation helper: formatted primary citation and DOI for the loaded entry, plus the viewer citation. *`cite`, with AlphaFold's articles for predicted models.*
- [ ] **E12-S13** (P2, M) Embeddable viewer: an `<iframe>` snippet that shows a shared session read-only with scene navigation.
- [ ] **E12-S14** (P2, M) Export geometry for 3D printing or other tools (GLB, STL, OBJ).
- [ ] **E12-S15** (P2, L) Import PyMOL `.pse` sessions (best effort; clearly labelled as partial).

### Epic 13 — Learning features for biochemistry students

*What makes this more than a PyMOL clone.*

- [x] **E13-S1** (P0, M) **Structure info panel:** title, organism, experimental method, resolution, R-work/R-free, deposition date, citation, and a list of entities (chains, ligands with full chemical names, ions) — from RCSB / PDBe metadata. *The Learn panel’s first topic: title, keywords, method, resolution, R-work and R-free, dates, citation with a DOI link, organisms, and every entity with its chains, copies, weight, formula and UniProt accession. All of it from the file itself, so it works for files from the computer too.*
- [x] **E13-S2** (P0, S) **Plain-language quality notes:** what the resolution means for what can be trusted ("at 3.2 Å, side-chain positions are approximate"), a warning for missing residues, and an explanation of pLDDT for predicted models. *Notes by resolution band, with the R-work/R-free gap, missing residues, alternate locations, no hydrogens, assemblies, NMR ensembles and the pLDDT bands of a predicted model.*
- [x] **E13-S3** (P0, S) **Residue card:** clicking a residue shows its full name, three- and one-letter codes, side-chain structure drawing, property class, typical pKa where relevant, and its role if annotated (active site, binding site, modified). *Name, codes, a drawing of the amino acid, class, weight, pKa, hydropathy, secondary structure, φ and ψ, B-factor, occupancy, alternate locations, its disulfide partner, what the depositors say it takes part in, and what it is bonded to.*
- [x] **E13-S4** (P0, S) **Amino acid reference:** a browsable chart of the 20 amino acids grouped by property; choosing one selects all instances in the structure. *Grouped by property, with what each group is for; choosing one selects every one of them and shows its drawing, pKa and hydropathy.*
- [x] **E13-S5** (P1, M) **Levels of structure view:** a four-step control (primary → secondary → tertiary → quaternary) that changes representation and explains each level using the loaded protein. *`level primary` to `level quaternary`, each running ordinary commands so the log shows how the view was made.*
- [x] **E13-S6** (P1, L) **Guided tours:** a tour is a sequence of scenes with narration text and highlights. Ship with tours for: hemoglobin and myoglobin (oxygen binding, T vs R), chymotrypsin (catalytic triad), lysozyme (substrate binding), DNA double helix (base pairing and grooves), GFP (chromophore in a β-barrel), an antibody Fab–antigen complex, a potassium channel (selectivity filter), insulin (disulfides, hexamer), collagen (triple helix), ATP synthase (rotary mechanism). *Ten tours, 4 to 8 steps each. A step is self-contained: it loads what it needs, clears what the last one drew, and is made of commands anyone could type. A unit test parses every command of every step, and checks the selections against the structures that are test fixtures.*
- [x] **E13-S7** (P1, M) **Tour authoring:** an instructor can build a tour from their own scenes and text, and share it as a link or file. *`lesson`, `narrate` and `question` put a title, a text and a question on a stored scene. The notes are part of the scenes, so a lesson is shared as a link or a `.heme` file like any other session.*
- [x] **E13-S8** (P1, S) **Glossary tooltips:** technical terms throughout the UI (B-factor, asymmetric unit, altloc, heteroatom, SASA, RMSD, φ/ψ) have a short definition on hover and a link to a longer explanation. *25 terms. `<Term>` underlines a word, explains it on hover and opens the glossary at it. It is used in the Learn panel, the analyses and the sidebar’s options.*
- [x] **E13-S9** (P1, M) **Functional annotations:** active sites, binding sites, domains, post-translational modifications and disease variants from UniProt (mapped via SIFTS) appear as selectable items and sequence tracks. *From UniProt, mapped through the alignment the file itself gives in `struct_ref_seq` rather than a second SIFTS call. Active sites, binding sites, domains, motifs, modifications, disulfides, natural variants and mutagenesis, each selectable, with marks under the sequence.*
- [x] **E13-S10** (P1, M) **Mutation tool:** replace one residue with another, choose a rotamer from a library, and see clashes and lost or gained interactions. Clearly labelled as a geometric model, not a prediction of stability. *`mutate` keeps the backbone, builds the side chain from ideal geometry and puts it in a rotamer of the Top8000 library, then reports clashes and the interactions lost and gained. Undo takes it back.*
- [x] **E13-S11** (P1, S) **Ligand card:** name, formula, 2D structure, molecular weight, and links to PDB ligand page / PubChem / DrugBank where available. *Name, synonyms, formula, weight, copies, the flat drawing, and links to RCSB, PubChem and DrugBank.*
- [x] **E13-S12** (P1, S) **"What can I do next?" prompts:** context-sensitive suggestions after loading ("This entry has 2 ligands — show binding sites?", "This is an NMR ensemble — play states?"). *Built from what is actually in the entry: its tour, its ligands, its chains, whether it is predicted, has several states or an assembly.*
- [x] **E13-S13** (P1, M) **Worksheet mode:** an instructor attaches questions to scenes; a student answers in-app (text, or "select the residue that…" answered by clicking), and exports answers as a PDF or file. No accounts; nothing stored server-side. *Questions are answered in the panel, by typing or by clicking a residue; answers stay in the browser and are saved as a text file.*
- [x] **E13-S14** (P1, S) **Interactive onboarding:** a two-minute first-run walkthrough of navigation, selection, and show/hide/colour, skippable and replayable. *Six steps, shown once when the first structure opens and replayable from the Learn panel.*
- [ ] **E13-S15** (P2, M) **Command-line tutor:** short exercises that teach the selection language ("select all lysines within 5 Å of the heme") and check the result.
- [ ] **E13-S16** (P2, M) **Enzyme mechanism steps:** for tours with multiple structures along a reaction pathway, step through states with morphing (depends on E11-S8).
- [ ] **E13-S17** (P2, S) **Pathway and context links:** links out to PDB-101 "Molecule of the Month", UniProt, and enzyme (EC) entries for the loaded protein.
- [ ] **E13-S18** (P2, M) **Notes:** personal text notes attached to a session or to specific residues, saved with the session.

### Epic 14 — Experimental data and symmetry

- [x] **E14-S1** (P1, M) **Electron density:** fetch 2Fo–Fc and Fo–Fc maps for X-ray entries from a public density server, shown as mesh around the current selection with adjustable contour level (σ) and radius (`isomesh`-style). *`density`, or “Electron density” in the Analysis panel: around a ligand or the selection, as mesh or surface, up to 5 Å away. Many classic entries, 4HHB among them, have no deposited measurements; Heme says so.*
- [x] **E14-S2** (P1, S) A short explainer accompanies density display: what the map is, what contour level means, and how to judge whether a ligand is supported by density. *“How to read it” in the density panel, and a verdict on the chosen atoms: how many lie above 1σ.*
- [x] **E14-S3** (P1, M) **Cryo-EM maps:** fetch the EMDB map associated with an entry (streamed/downsampled) and display as surface or mesh with level control. *`density` without a selection shows the whole map, coarsely; around a part of it, in detail. It starts at the level the authors recommend, or lower where the coarse map would fall to pieces.*
- [x] **E14-S4** (P1, M) **Crystal symmetry:** show the unit cell and generate symmetry mates within a distance (`symexp`), to illustrate crystal packing. *A → Crystal on an object: “Unit cell”, and “Neighbours” within 5 Å, in grey and in a group of their own. `symexp` takes any distance up to 50 Å.*
- [x] **E14-S5** (P1, S) Biological assembly generation with each copy colourable separately (extends E1-S9). *`color by copy`, `color red, copy 2`, and a row for each copy in the object panel. The sequence viewer lists a chain once, so it keeps the shared colours.*
- [ ] **E14-S6** (P2, M) Load local map files (`.ccp4`, `.mrc`, `.map`, `.dsn6`) and volume data (`.cube`).
- [ ] **E14-S7** (P2, M) Validation overlay: wwPDB validation outliers (clashes, Ramachandran, rotamer, RSRZ) coloured on the structure with a summary.
- [ ] **E14-S8** (P2, M) Membrane orientation planes for membrane proteins (from OPM or computed).

### Epic 15 — Quality, performance, accessibility, delivery

*Runs continuously from M1.*

- [ ] **E15-S1** (P0, S) **Performance budgets** enforced in CI, using M0 baselines: app shell interactive < 1.5 s; first structure (4HHB) on screen < 3 s on a mid-range laptop on broadband; ≥ 30 fps rotating a 50k-atom structure on integrated graphics. *M0: 4HHB takes 3.1 s with the processor slowed to a quarter, before any download, so the second budget needs work; integrated graphics are untested. Repeat with `pnpm measure`.*
- [ ] **E15-S2** (P0, M) **Screenshot regression tests** for each representation and colour scheme against small fixture structures, with a tolerance for GPU differences.
- [ ] **E15-S3** (P0, M) **Parser test suites:** selection-language and command-parser tests, including a corpus of expressions from PyMOL tutorials with expected atom counts.
- [ ] **E15-S4** (P0, S) Heavy work (parsing large files, surfaces, analysis) runs in workers; the UI never blocks for more than 100 ms.
- [ ] **E15-S5** (P0, M) **Accessibility:** full keyboard operation of all panels and menus, visible focus, screen-reader labels, WCAG AA contrast, reduced-motion respected for transitions and spin.
- [ ] **E15-S6** (P1, S) Responsive layout down to tablet (sidebar collapses, inspector becomes a sheet); view-only layout on phones.
- [ ] **E15-S14** (P2, S) Additional themes from the design system's palettes (`tokens/palettes.css`: Blackbird, Light, high contrast) and its other background tints, selectable in settings. The red-tinted Dark stays the default.
- [ ] **E15-S7** (P1, S) Browser support matrix tested: current Chrome, Edge, Firefox, Safari; Chromebooks explicitly.
- [ ] **E15-S8** (P1, S) Static deployment with preview builds per pull request.
- [ ] **E15-S9** (P1, M) User documentation site: getting started, command reference (generated from the command registry), selection-language reference, PyMOL compatibility table.
- [ ] **E15-S10** (P1, S) Error reporting that captures engine and UI errors with a "copy diagnostic info" action; no telemetry without opt-in.
- [ ] **E15-S11** (P2, M) Installable PWA with offline shell and cached structures (pairs with E1-S13).
- [ ] **E15-S12** (P2, M) Evaluate Mol\*'s own WebGPU support once it is production-ready. (Our own WebGPU renderer is v2: [backlog-renderer.md](backlog-renderer.md).)
- [ ] **E15-S13** (P2, S) Internationalisation scaffolding: all UI strings externalised.

---

## 6. Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Mol\*'s headless API is large and thinly documented | Slow early progress; fragile integration | M0 spike is time-boxed and produces a list of APIs we depend on; engine boundary (D4); pin the Mol\* version and upgrade deliberately |
| Solid 2 ecosystem immaturity | A needed library has no 2.0 support | Keep dependencies few; write small primitives ourselves; check compatibility before adopting anything |
| Users expect full PyMOL command parity | Frustration when a tutorial command fails | Explicit compatibility table; unsupported commands fail with a clear message naming the gap; log which unsupported commands are attempted (locally) to prioritise |
| Bundle size (Mol\* is several MB) | Slow first load on school Wi-Fi | Lazy-load engine; import Mol\* modules individually; split analysis and learning content into separate chunks; budgets in CI |
| Weak GPUs (Chromebooks, old laptops) | Unusable on the hardware students actually have | Quality tiers auto-selected from a quick benchmark; level-of-detail (E3-S12); test on a real Chromebook each milestone |
| Third-party data services change or go down | Loading or metadata breaks | Thin, isolated data clients; fall back between RCSB and PDBe; local file loading always works; cache |
| Session format churn | Old share links break | Version the session schema from day one; write migrations; keep a fixture of old sessions in tests |
| Scope | Epic 13 alone could absorb the project | Milestone exit tests gate progress; P2 items are not started until the milestone's P0/P1 are done |

---

## 7. Open questions

1. **Audience for v1:** one student's own use, a specific course, or a public tool? This sets how much of Epic 13's instructor tooling (tours, worksheets) is in v1.
2. **Hosting and licence:** settled. The source is public under the MIT licence, and the site is on Cloudflare Pages.
3. **Name:** keep "Heme"?
4. **PyMOL session import (E12-S15):** how important is opening existing `.pse` files from a lab?
5. **Design-system upkeep:** `design-system/` is a snapshot. If xxplorer's look changes, should heme follow (re-copy and regenerate `heme/tokens.css`) or stay frozen?

---

## 8. Suggested first two weeks

1. E0-S1 → E0-S5, E0-S11: scaffold, app shell in the design system's look, headless Mol\* on a canvas, `Engine` interface, bridge, command bus.
2. E0-S6, E0-S7: selection-transpiler evaluation and baseline measurements.
3. E0-S10: spike report; confirm D6.
4. Start M1 with E1-S1, E1-S5, E2-S1, E3-S1 — a typed PDB ID to a navigable cartoon.
