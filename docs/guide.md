# User guide

What you can do in Heme, and how. Everything here works with the mouse or as a typed command, and the log shows the command behind every click. [commands.md](commands.md) lists every command and setting, and [selections.md](selections.md) says how to choose atoms.

## Opening structures

| To open | Do this |
|---|---|
| A PDB entry | Search by name, or `fetch 4hhb` |
| An AlphaFold model | `fetch P69905`, with the UniProt accession |
| A ligand | `fetch ATP` |
| Your own file | Drag it onto the window: PDB, mmCIF, BinaryCIF, SDF, MOL or MOL2, also gzipped. It stays on your computer. |
| Another model of an NMR ensemble | The slider under its name, or `set state, 5`. `mplay` plays them, and `set all_states, on` shows all at once. |
| A biological assembly | `set assembly, 1`, or `off` for what the file lists |

## Looking around

| To look around | Do this |
|---|---|
| Rotate, move, zoom | Drag, right-drag, scroll. PyMOL's three-button mouse is in the view options. |
| Select | Click. Shift-click adds or removes; the status bar sets what a click selects. |
| Centre, or more | Double-click, right-click |
| See everything again | “Reset view” on the 3D view, or R |
| Cut the scene open | Shift-scroll, or `clip near, -10` |
| See every key | Press `?` |

## Changing how it is drawn

| To change how it is drawn | Do this |
|---|---|
| Show or hide a part | `show sticks, resn HEM`, `hide cartoon, chain A`, `as surface`. Also `ball_and_stick`, `ribbon`, `lines`, `spheres`, `nb_spheres`, `mesh` and `dots`. |
| Apply a preset | The grid button, or `preset ligand_sites` |
| See through a surface or cartoon | The Drawing tab of the view options, or `set transparency, 0.5` |
| Change the cartoon | `cartoon tube`, `cartoon putty` (thicker where the B-factor is higher) |
| Hide hydrogens | `set hydrogens, none`, or `polar` |
| Pick an alternate location | `set altloc, B` |

## Working with objects

| To work with objects | Do this |
|---|---|
| Turn one on or off | Click its name in the panel. The arrow next to it lists its chains, ligands, ions and waters, which turn on and off too. |
| Do something with it | Its **A**ction, **S**how, **H**ide, **L**abel and **C**olour menus. Those of `all` act on everything. |
| Make a part its own object | `create heme, resn HEM`, or `extract` to take it out of the first one |
| Remove atoms | `remove solvent` |
| Rename one | `set_name 4hhb, deoxy` |
| Order and group them | Drag the rows, or `group globins, 4hhb 1mbo` |
| Label residues | `label resi 87, resn+" "+resi`; `label` on its own clears them. The Drawing tab of the view options changes how they look, and lets you drag them. |

## Using the sequence

| To use the sequence | Do this |
|---|---|
| Select residues | Click or drag over the letters under the 3D view. Shift adds or removes. A chain's own letter selects all of it. |
| See more, or less | “Ala” writes names in full, and “Chains” shows each chain as one bar |
| Find a motif | Type it, such as `N[^P][ST]`, and press Enter to select every match |
| Copy it | The button next to a chain's letter copies it as FASTA |
| Hide it | The Sequence button, or `set seq_view, off` |

## Colouring

| To colour it | Do this |
|---|---|
| Colour a part | The palette button colours the selection, or everything. Or `color marine, chain A` and `color #4a9ff0, resi 87`. |
| Colour by something | `color by hydrophobicity`, `b_factor`, `ss`, `charge` and more; `help color` lists them |
| Colour carbons | `util.cnc` leaves them alone, `util.cbag` makes them green |
| Colour from low to high | `spectrum b, blue_white_red, polymer` |
| Name a colour | `set_color mine, [0.7, 0.1, 0.15]` |

## Figures and sharing

| To make figures and share | Do this |
|---|---|
| Save or copy a picture | The Export button has sizes for journals, slides and posters. Or `png figure.png, 8.9cm, , white, dpi=600`. |
| Change the style and light | The same panel, or `set ray_trace_mode, 1`, `set ray_shadows, on` and `lighting glossy` |
| Write its caption | Under the picture options, or `caption`. What to cite is under “Save & share”, or `cite`. |
| Keep scenes | `scene site, store`, or Shift+F1. Click one in the strip to go back; drag to reorder. |
| Make a movie | The Movie tab, or `movie turn.mp4` and `movie tour.webm, scenes` |
| Save everything | `save figure.heme`, and drop that file on the window to go on |
| Send a link | “Copy link”, or `share`. The whole view is in the link, and nothing is uploaded. |

## Measuring and comparing

| To measure and compare | Do this |
|---|---|
| Measure | Press `M` or the ruler button, then click two atoms for a distance, three for an angle or four for a dihedral. Or `distance A/87/NE2, A/142/FE`. |
| Find polar contacts | Right-click and choose Contacts, or `distance resn HEM, polymer, mode=2` |
| See all values, or save them | The Measurements tab next to the log, or `save values.csv` |
| Look at a ligand up close | Click it. Its neighbours, interactions and a flat drawing show, and Escape goes back. Or `focus resn HEM and chain A`. |
| See where two chains touch | The Analysis button, then “Look at an interface”. Or `interface chain A, chain B`. |
| Find interactions | A → Interactions, or `interactions resn HEM, all` |
| Plot or list something | The Analysis button: Ramachandran plot, B-factors or pLDDT, surface area, contact map, disulfide bonds and composition. Clicks select in 3D, and all of it can be saved. |
| Lay one structure over another | “Compare structures” in the analysis panel, or `align 1mbn, 4hhb and chain A`, or `super` when the sequences differ |
| See where they differ | `color by deviation`, the plot in the same panel, and “Aligned” above the sequences |
| See what moves in an NMR ensemble | “Ensemble of states” in the analysis panel, or `intra_fit 1d3z and resi 1-70` and `rmsf 1d3z` |
| Add hydrogens | `h_add` |
| See the neighbours in the crystal | A → Crystal → Neighbours, or `symexp near_, 1lyz, 1lyz, 5`. “Unit cell” beside it draws the box that repeats. |
| Tell the copies in an assembly apart | “Colour each of the copies” under the assembly menu, or `color by copy`. `color red, copy 2` is for one of them. |
| See the density a model was built from | “Electron density” in the analysis panel, or `density resn HEM`. For cryo-EM entries `density` shows the whole map. `isolevel density, 1.5` moves the contour. |
| List something about atoms | `iterate name CA, resn, resi, b` |

## Learning about what you opened

| To learn about what you opened | Do this |
|---|---|
| Read about the entry | The Learn button (?), or `learn about`: method, resolution, R-free, who deposited it and when, every chain and ligand, and what can be trusted at that resolution |
| Read about one residue or ligand | Click it, then the Learn button, or `learn residue, chain A and resi 87`. Ligands link out to RCSB, PubChem and DrugBank. |
| Look up a word | Any word with a dotted underline explains itself on hover. The whole list is in `learn glossary`. |
| See the twenty amino acids | `learn amino_acids`. Choosing one selects every one of them. |
| Walk through the levels of structure | `level primary`, then secondary, tertiary and quaternary |
| Follow a guided tour | `tour` lists ten of them — haemoglobin, chymotrypsin, lysozyme, DNA, GFP, an antibody, a potassium channel, insulin, collagen and ATP synthase. `tour oxygen` opens one. |
| See what a protein does | `learn sites`: active sites, binding sites, domains, modifications and natural variants from UniProt, selectable and marked under the sequence |
| Change a residue into another | `mutate chain A and resi 87, TRP`, or the residue card. It says what the new side chain runs into. |
| Make a lesson of your own | Store scenes, then `narrate 001, Title, Text` and `question 001, text, Why…?`. Share it with `share` or `save lesson.heme`. |
| Start again from the beginning | “Walk me through Heme” under `tour` |

## Using commands

| To use commands | Do this |
|---|---|
| Finish a word | Tab. The up arrow brings back earlier lines. |
| Learn what a button does | Look at the log. Click a line to change it, or run it again. |
| Take something back | Ctrl or ⌘ with Z, the Undo button, or `undo` |
| Remove something | The × on its row in the sidebar. The one beside “all” removes everything. |
| Start over | Click “Heme” at the top left. Undo brings back what was there. |
| Run a PyMOL script | Drop the `.pml` file on the window, or paste it on the Script tab |
| Save what you did as a script | `save figure.pml` |
