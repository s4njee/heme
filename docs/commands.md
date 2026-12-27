# Commands, scripts and settings

Heme's command line follows PyMOL's. `help` lists the commands, `help distance` explains one, and `help stick_radius` explains a setting.

```
command argument, argument, name=argument
```

- The beginning of a name is enough if only one command starts that way: `spec` is `spectrum`.
- `;` separates commands on one line, `#` starts a comment, and `\` at the end of a line continues on the next.
- Text with commas or semicolons in it goes in quotes. Commas inside brackets need none.
- Tab completes commands, representations, colours, settings and the names of objects, chains and ligands. Press it again to go through the options.
- The up and down arrows bring back earlier lines, also those from another day. Shift+Enter starts another line, and several lines can be pasted at once.

## Commands

Arguments in square brackets can be left out. See [selections.md](selections.md) for how to write a selection.

### Files and objects

| Command | Does |
|---|---|
| `fetch code, [name]` | Downloads a PDB entry, an AlphaFold model or a ligand |
| `load filename, [object]` | Shows a file that you opened |
| `save filename, [selection]` | Saves atoms (`.pdb`, `.cif`), sequences (`.fasta`), measurements (`.csv`), everything as it is (`.heme`), the commands so far (`.pml`) or a picture (`.png`) |
| `create name, [selection], [source_state]`, `extract …` | Copies atoms into a new object, or moves them there |
| `split_states object, [first], [last], [prefix]` | Makes an object of each state |
| `symexp prefix, object, selection, cutoff` | Adds the neighbours in the crystal |
| `h_add [selection]` | Adds missing hydrogens |
| `remove selection` | Takes atoms out. `remove solvent` and `remove hydrogens` are the usual ones. |
| `delete name`, `set_name old_name, new_name` | For objects, selections, measurements and interactions |
| `enable [name]`, `disable [name]` | Turn them on and off |
| `group name, members`, `ungroup members`, `order names, [sort], [location]` | Arrange the panel |

### Looks

| Command | Does |
|---|---|
| `show representation, [selection]`, `hide …`, `as …` | `cartoon`, `ribbon`, `sticks`, `ball_and_stick`, `lines`, `spheres`, `nb_spheres`, `surface`, `mesh`, `dots`, `labels`, `cell` |
| `cartoon type, [object]` | `automatic`, `tube` or `putty` |
| `preset name, [object]` | A ready-made look. `preset.simple 4hhb` works too. |
| `label [selection], [expression]` | Writes next to atoms. Without an expression, takes the labels away. |
| `color color, [selection]` | A name, `#4a9ff0`, or `by` something, which only Heme has |
| `spectrum [expression], [palette], [selection], [minimum], [maximum], [byres]` | Colours from low to high |
| `set_color name, rgb` | Names a colour |
| `util.cbc`, `util.cnc`, `util.cbss`, `util.chainbow` | By chain, element, secondary structure, or as a rainbow |
| `util.cbag`, `util.cbac`, `util.cbam`, `util.cbay`, `util.cbas`, `util.cbaw`, `util.cbab`, `util.cbao`, `util.cbap`, `util.cbak` | By element, with carbons of one colour |
| `dss [object]` | Works out helices and strands from the coordinates |
| `bg_color [color]` | The background |
| `set name, [value], [selection]`, `get name, [selection]` | [Settings](#settings) |

### Measuring and comparing

| Command | Does |
|---|---|
| `distance name, selection1, selection2, [cutoff], [mode], [label]` | From each atom of one to each of the other. `label=off` leaves the values out. |
| `angle name, selection1, selection2, selection3` | At the second atom |
| `dihedral name, selection1, selection2, selection3, selection4` | Around the bond in the middle |
| `align mobile, target, [cutoff], [cycles]` | Lays one object over another by sequence |
| `super mobile, target` | The same by shape, for proteins whose sequences differ |
| `pair_fit mobile, target, [more]` | Fits the atoms you name on others, in the order of the file: `pair_fit a and resi 5+9+12 and name CA, b and resi 7+11+14 and name CA`. More pairs of selections can follow. |
| `intra_fit selection, [state]` | Lays all states of an object over one of them, by the atoms you name |
| `rmsf [selection]` | How far each residue strays from its mean place over the states. Only in Heme. |
| `rms mobile, target`, `rms_cur …` | How well atoms fit, at best and where they are |
| `count_atoms [selection]`, `get_extent [selection]` | How many, and how large |
| `iterate selection, expression` | Lists things about each atom: `iterate name CA, resn, resi, b` |

The name of a measurement can be left out: `distance A/87/NE2, A/142/FE`.

`mode` says what to measure between:

| `mode` | Measures |
|---|---|
| `0`, `atoms` | Between atoms, as without a mode |
| `2`, `polar` | Polar contacts, which are possible hydrogen bonds. Only for `distance`. |
| `4`, `centers` | From the middle of each selection, such as a ring: `distance byring A/87/CG, byring A/142/C2A, mode=4` |
| `mass` | From the centre of mass of each selection. Only in Heme. |

`angle` and `dihedral` take `mode` too. `hide labels, name` hides the values of a measurement, and `set dash_color, cyan, name` gives it a colour.

### Interactions and analysis

The Analysis button in the toolbar opens a panel with all of this. A click in one of its plots or tables selects in the 3D view.

| Command | Does |
|---|---|
| `focus selection` | Looks at a ligand or residue up close: what is around it in sticks, its interactions, and the rest dimmed. Clicking a ligand does the same. |
| `interface selection1, selection2` | The same for where two parts touch, with how much surface they hide from water |
| `unfocus` | Ends either. So does Escape. |
| `interactions selection1, [selection2], [types], [name]` | Finds and draws interactions. Without a second selection, with everything around. |
| `backbone_bonds [selection], [name]` | Hydrogen bonds that hold helices and sheets together, by DSSP's rule |
| `show_interactions [types], [name]`, `hide_interactions …` | Draws some types, or leaves them out |
| `disulfides [selection]` | Lists bonds between cysteines |
| `ramachandran [selection]` | Counts residues whose φ and ψ are allowed, and lists the outliers |
| `get_area [selection]` | How much of it water can reach |
| `composition [selection]` | Residues, weight, charge at pH 7 and pI |
| `save_table table, filename, [selection]` | Saves `interactions`, `focus`, `torsions`, `b_factors`, `areas`, `disulfides`, `distances`, `ca_distances`, `composition`, `alignment` or `rmsf` as `.csv` |

The types of interactions, and what counts as one:

| Type | Between |
|---|---|
| `hbond` | A donor and an acceptor, at angles that a hydrogen allows |
| `salt_bridge` | Opposite charges at most 4 Å apart |
| `pi_stacking`, `cation_pi` | Two aromatic rings, or a ring and a positive charge |
| `hydrophobic` | Carbons at most 4 Å apart that have only carbon and hydrogen around them. Of several between two residues, the shortest. |
| `metal` | A metal ion and what holds it |
| `halogen` | Chlorine, bromine or iodine and an acceptor in line with its bond |
| `helix_bond`, `turn_bond`, `pi_bond`, `ladder_bond` | Backbones: four, three or five residues apart, or further |

They are worked out from where the atoms are, so take them as likely rather than proven.

The areas of the Ramachandran plot come from a model of a residue with hard atoms, as Ramachandran and Sasisekharan made them in 1968. Programs such as MolProbity use statistics from good structures instead, so the numbers of outliers differ. Weight, charge and pI are calculated as in ExPASy's ProtParam, from the residues that were seen.

### Density maps

| Command | Does |
|---|---|
| `density [selection], [level], [radius], [style], [name]` | Downloads what a PDB entry was built from, and draws it around a selection. For a crystal that is 2Fo–Fc in blue as `density`, at 1σ unless you say otherwise, and Fo–Fc at ±3σ in green and red as `density_diff`. For cryo-EM it is the EMDB map, at the level its authors recommend. |
| `isolevel name, level` | Moves the contour of a map: in σ for crystals, in the map's own units for cryo-EM |
| `contour style, [radius], [name]` | `mesh` or `surface`, and how far from the atoms, up to 5 Å |

Only entries of the PDB have maps, and only those whose measurements were deposited, which became a rule in 2008. A cryo-EM map without a selection is shown as a whole, at less detail.

### Learning (only in Heme)

The Learn button in the toolbar opens a panel that explains what is on screen: the entry and what can be trusted in it, a card for any residue or ligand you click, the twenty amino acids, the four levels of structure, what UniProt says the protein does, guided tours and a glossary. Words with a dotted underline anywhere in Heme have their meaning on hover.

| Command | Does |
|---|---|
| `learn [topic], [item]` | Opens the panel at `about`, `residue`, `amino_acids`, `levels`, `sites`, `tour`, `worksheet` or `glossary` |
| `level name, [object]` | Shows `primary`, `secondary`, `tertiary` or `quaternary` structure, and explains it on what is loaded |
| `tour [name]` | Opens a guided tour, or lists them |
| `mutate selection, residue, [rotamer]` | Makes one residue into another amino acid, keeping its backbone, and says what it runs into |
| `rotamers residue` | The shapes a side chain is usually found in, with how often each is seen |
| `lesson [title]` | Names the lesson that narrated scenes make up |
| `narrate key, [title], [text]` | Puts something to read on a stored scene, which makes it a step of a tour of your own |
| `question key, kind, [prompt]` | Asks something at a narrated scene: `text` to write an answer, `select` to answer by clicking, `none` to take it away |

`mutate` builds the side chain from ideal geometry and puts it in a rotamer of the Top8000 library (Hintze et al. 2016). Nothing is minimised and nothing is predicted: clashes mean the shape doesn't fit as drawn, not that the protein would fall apart. `undo` takes a mutation back.

A tour of your own is made of scenes: store one with `scene 001, store`, then `narrate 001, Title, What to look at`. `share` turns the lot into a link and `save lesson.heme` into a file. Answers a student types stay in their own browser, and “Save my answers” writes them to a file; nothing is sent anywhere.

### Looking around

| Command | Does |
|---|---|
| `select name, [selection]`, `deselect` | Names a selection, or stops marking it |
| `zoom [selection], [buffer]`, `center [selection]`, `orient [selection]`, `reset` | Aim the camera |
| `turn axis, angle`, `move axis, distance` | Turn or slide the scene |
| `clip mode, distance, [selection]` | Cuts the scene open |
| `rock [switch]`, `spin [switch]` | Keep it moving. PyMOL has no `spin`. |
| `mplay [object]`, `mstop [object]` | Play the states of an object |
| `scene key, [action], [new_key]` | `scene site, store` keeps how everything looks, and `scene site` goes back. Also `rename`, `delete`, `next`, `previous` and `list`. |
| `scene_order names, [sort], [location]` | Arranges the scenes, for the strip, `scene next` and movies |
| `view key, [action]` | The same for the camera alone |
| `get_view`, `set_view (18 numbers)` | The camera as PyMOL writes it, to go from one program to the other |

### Pictures, movies, sharing and undo

| Command | Does |
|---|---|
| `png filename, [width], [height], [background], [legend], [dpi], [ray]` | Saves a picture. Sizes are in pixels, or such as `8cm` with a `dpi`. The background can be `transparent`. |
| `ray [width], [height]`, `draw …` | The size of the next `png`, with or without shadows |
| `copy_image [width], [height], [background]` | Copies a picture instead. Only in Heme. |
| `lighting name` | `matte`, `glossy` or `flat`. Only in Heme. |
| `movie filename, [kind], [seconds], [width], [height], [fps]` | Saves a `.mp4`, `.webm` or `.gif`: `turntable`, `rock`, or `scenes` for from each scene to the next. Only in Heme. |
| `caption` | Writes a legend for a figure of what is shown. Only in Heme. |
| `cite [object]` | What to cite: the article, the PDB entry and the viewer. Only in Heme. |
| `share` | Copies a link that opens the view. Only in Heme. |
| `reinitialize` | Starts over: nothing is loaded, and all settings are as at first |
| `undo [steps]`, `redo [steps]` | Also Ctrl or ⌘ with Z, and with Shift and Z |
| `run filename, [on_error]`, `@filename` | Runs a script that you opened. `on_error=continue` goes on after mistakes. |
| `help [command]` | |

## Scripts

Open a `.pml` file, drop it on the window, or paste it on the Script tab. It is shown first and runs when you press Run. If something is wrong, the log says in which line, and the script stops there unless “Go on after mistakes” is ticked.

“Save commands so far” makes such a script from what you did, with the mouse or by typing. Commands that you took back aren't in it. Files from your computer have to be opened again before it can load them.

Scripts can't contain Python: neither `cmd.color(…)` nor `python … python end`.

## Sessions and links

A session is the list of commands that made the scene, with the camera and your own files. Entries from the PDB are downloaded again when it is opened.

- **In this browser** Heme keeps the last one by itself. A reload brings it back, and the start page offers to go on with it.
- **As a file**, `save figure.heme` keeps everything, also files from your computer. Drop it on the window to open it. If something was there, undo brings that back.
- **As a link**, `share` puts all of it into the address. Nothing is uploaded, so anyone who has the link can open the view, and nobody else. Links can't hold files from your computer, or more than some 8,000 characters. Heme then says to save a file.

Opening one only rebuilds the scene: commands in it that would save or copy something are left out.

## Undo

The last 50 commands can be taken back, even `delete` and `remove`. Turning and zooming by hand isn't a command, so undo leaves the camera alone unless the command moved it.

## Settings

`set name, value` changes everything, and `set name, value, object` changes one object where that makes sense. `get name` tells what it is now.

| Setting | Values | |
|---|---|---|
| `transparency`, `cartoon_transparency`, `stick_transparency`, `sphere_transparency` | 0 to 1 | `transparency` is for surfaces |
| `stick_radius`, `cartoon_tube_radius`, `nb_spheres_size` | Å | |
| `sphere_scale` | a number | 1 is the van der Waals radius |
| `line_width` | a number | |
| `valence` | on, off | Double bonds as two |
| `cartoon_fancy_helices`, `cartoon_cylindrical_helices` | on, off | |
| `cartoon_bases` | rings, blocks | Only in Heme |
| `surface_shape` | excluded, accessible, gaussian | Only in Heme |
| `surface_solvent` | on, off | PyMOL's way to choose the first two |
| `solvent_radius` | Å | |
| `hydrogens` | all, polar, none | Only in Heme |
| `altloc` | a letter, all | Only in Heme |
| `two_sided_lighting` | on, off | |
| `label_size` | points | 14 is the usual. Labels grow as you zoom in, unlike PyMOL's. |
| `label_color` | a colour, default | `default` is white, or black on a light background |
| `label_outline_color` | a colour, default, none | The edge of the letters |
| `label_bg_color` | a colour, none | A box behind the letters |
| `label_placement_offset` | `[x, y, z]` in Å | Needs a selection or the name of a measurement. Dragging a label sets it. |
| `dash_color`, `dash_length`, `dash_radius` | a colour, Å | Of measurements |
| `state`, `all_states`, `movie_fps` | a number, on or off | |
| `assembly` | a number, off | Only in Heme. Its copies are `copy 1`, `copy 2` and so on in selections, and `color by copy` tells them apart. |
| `orthoscopic`, `field_of_view` | on or off, 15 to 90 | |
| `depth_cue` | on, off | |
| `bg_rgb` | a colour | |
| `ray_shadows` | on, off | Shows at once, not only in pictures |
| `ray_trace_mode` | 0 to 3 | Normal, with a black outline, only lines, or like a comic. Shows at once. |
| `ambient_occlusion_mode` | on, off | Darkens corners and pockets |
| `ambient`, `direct`, `specular` | 0 to 1 | Light from all sides, light from one side, and shine |
| `shininess` | 0 to 100 | How small and sharp bright spots are |
| `ray_opaque_background` | on, off | off for pictures without a background |
| `mouse_mode`, `mouse_selection_mode` | see `help` | |
| `seq_view`, `legend`, `axes` | on, off | `legend` and `axes` only in Heme |

These have something else in their place, which Heme says when you try them:

| PyMOL's setting | In Heme |
|---|---|
| `cartoon_color`, `stick_color`, `sphere_color`, `surface_color`, `ribbon_color` | `color` with a selection |
| `dash_width` | `dash_radius` |
| `dash_gap` | Gaps are as long as `dash_length` |
| `cartoon_ring_mode`, `cartoon_nucleic_acid_mode` | `cartoon_bases` |
| `fog`, `ortho` | `depth_cue`, `orthoscopic` |

PyMOL has hundreds of other settings. Heme says so when it doesn't know one, and doesn't pretend that it worked.

## What differs from PyMOL

- **Hydrogens** (`h_add`) can be added to PDB and mmCIF entries, but not to SDF or MOL files, and only to the first alternate location.
- **Polar contacts** (`mode=2`) are up to 3.5 Å long, or 4.1 Å with sulfur, unless you give a cutoff. The angles have to fit as well. Hydrogens are not looked at, even where a file has them, so a contact is a possible hydrogen bond, not a proven one. PyMOL's rules differ a little, and so can its list.
- **Label settings** hold for whole objects, except for `label_placement_offset`.
- **`super`** uses TM-align and pairs up Cα atoms, so its RMSD differs from PyMOL's. **`dss`** uses DSSP's rules.
- **`align`** pairs amino acids by BLOSUM62, as PyMOL does. **`align` and `super`** also tell how many residues are identical, and Heme remembers the last pair: `color by deviation` colours both by the distance between partners, and the sequence viewer shows them aligned. The TM-score is for the length of the shorter one.
- **`align`** moves whole objects. To fit two chains of one object, make one an object with `create` first.
- **After fitting**, an object's unit cell can't be shown, because it no longer lies in it.
- **`ray`** draws nothing itself: it sets up the next `png`. Shadows are approximate.
- **`iterate`** only lists, up to 200 lines. There is no `alter`.
- **`scene`** doesn't bring back objects that were deleted since. Undo does.
- **Not there at all**: electron density (`isomesh`, `map_new`), building and sculpting (`fragment`, `sculpt_activate`), movies made with `mset` (`movie` makes simpler ones), and Python. Heme names these when you try them.
