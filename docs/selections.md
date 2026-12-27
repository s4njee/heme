# Selections

Most commands take a selection, written as in PyMOL. Without one, they apply to everything.

```
show sticks, byres polymer within 4 of (resn HEM and chain A)
```

## Atoms by what they are

| Write | Short | Selects |
|---|---|---|
| `chain A` | `c.` | Chains A. `chain A+B` and `chain A:C` also work. Capitals matter: `chain a` is another chain. |
| `resi 10-20+30` | `i.` | Residue numbers, as in the paper. `100-` and `:5` are open ranges; `\-5` is residue −5. |
| `resn HIS` | `r.` | Residue names |
| `name CA` | `n.` | Atom names. `name C*` is every name that starts with C. |
| `elem FE` | `e.` | Elements |
| `ss H` | | Helices; `S` is strands and `L` the rest of the protein |
| `b > 50`, `q < 1` | | B factor and occupancy, with `<`, `<=`, `=`, `>=` and `>`. Also `x`, `y` and `z`. |
| `alt A` | | Alternate locations. `alt ''` is atoms that have none. |
| `segi A`, `id 5`, `index 5` | `s.`, `idx.` | mmCIF chain, atom number in the file, position in the file |
| `copy 2` | | One copy of the file's atoms in an assembly, counted from 1. PyMOL has no such word. |
| `state 3` | | Objects with at least three states, as NMR ensembles have |
| `4hhb`, `model 4hhb` | `m.` | An object. `1*` is every object whose name starts with 1. A group’s name stands for all its objects. |
| `A/87/CA` | | A path: chain, residue, atom. In full, `/object/segi/chain/resi/name`. |

These need no value: `all`, `none`, `polymer`, `polymer.protein`, `polymer.nucleic`, `organic`, `inorganic`, `solvent`, `hetatm`, `hydrogens`, `metals`, `backbone`, `sidechain`, `visible`, `enabled`.

## Names for selections

`select site, byres polymer within 4 of resn HEM` gives a selection a name. `site` then works like the name of an object: `show sticks, site`, or `site and name CA`. It keeps the atoms it has now, also when you go to another state or assembly.

Clicking in the 3D view makes a selection called `sele`, and so does `select` without a name. `deselect` stops marking it, and `delete site` forgets it.

## Combining and growing

From the tightest to the loosest. Brackets change the order.

| Write | Short | Result |
|---|---|---|
| `not A` | `!` | Everything else |
| `A and B`, `A - B` | `&` | In both; in A but not B |
| `bound_to A` | `bto.` | Atoms bonded to A |
| `A or B` | `\|` | In either |
| `A within 4 of B` | `w.` | Atoms of A at most 4 Å from B |
| `A near_to 4 of B` | `nto.` | The same, without B itself |
| `A beyond 4 of B` | `be.` | Atoms of A farther than 4 Å from B |
| `A around 4` | `a.` | Everything within 4 Å of A, without A |
| `A expand 4` | `x.` | The same, with A |
| `A extend 2` | `xt.` | A and what is up to 2 bonds away |
| `neighbor A` | `nbr.` | Atoms bonded to A, without A |
| `byres A` | `br.` | The whole residues of A. Likewise `bychain`, `byseg`, `bymolecule` and `byobject`. |
| `byring A` | | The rings, of up to 7 atoms, that A has atoms in |

So `byres polymer within 4 of resn HEM` finds the nearby atoms first and completes their residues last.

## Different from PyMOL

- **`bychain`** gives everything with the same chain letter, as `chain A` does. PyMOL also splits mmCIF files by `segi`, so there a heme and its protein count as different chains. Use `byseg` for that.
- **Two selections side by side** are an error. PyMOL joins them with “or”, which hides a forgotten “and”.
- **`resi -5`** is an error. PyMOL reads it as “up to 5”.
- **`index`** follows the order of the file. PyMOL sorts atoms first.
- **`state 3`** selects whole objects that have a third state. Distances are always measured in the state on display, which `set state, 3` changes.
- **`polymer`, `organic` and `solvent`** follow the file's own description of its molecules. PyMOL goes by residue and atom names.
- **Not supported yet:** `gap`, `rep`, `color`, `in`, `like`, `first`, `last`, `pepseq`, `donors`, `acceptors` and charges.
