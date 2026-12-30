# Ideas for new views

What Heme could show next, with a renderer of its own. All of these are views that Mol\* and PyMOL don't have, or only as a flat version. Each should do two things: make someone stop and look, and tell them something true about the molecule. Nothing here is promised; [backlog-renderer.md](backlog-renderer.md) has what is planned and built.

**For** says who gets the most from it: students of biochemistry, or anyone. **Size** is a guess: S is days, M is about a week and L is more, for one person.

| | Idea | For | Size | Builds on | Status |
|---|---|---|---|---|---|
| 1 | [Field lines](#1-field-lines) | Both | M–L | The electrostatic potential | Built, as `field` |
| 2 | [Sharp where certain](#2-sharp-where-certain) | Students | M | Mist | |
| 3 | [Hollows as light](#3-hollows-as-light) | Both | S–M | Mist | Built, as `hollows` |
| 4 | [Exploded view](#4-exploded-view) | Anyone | M | Shapes in motion | |
| 5 | [Only the bonds](#5-only-the-bonds) | Students | S | Interactions | |
| 6 | [True colours](#6-true-colours) | Anyone | S | Lamps | |
| 7 | [Sliced](#7-sliced) | Both | M | Clipping planes | |
| 8 | [Shiver](#8-shiver) | Students | M | Shapes in motion | |

## 1. Field lines

Built in December 2026. Try `field` on 1BNA or 1ZAA, and `field resn THA` on 1ACJ.

Glowing lines run from the positive patches of a protein to the negative ones, with sparks drifting along them.

- **Teaches:** why a charged substrate is pulled into an active site, and that a protein acts on what is far from its surface.
- **Good examples:** superoxide dismutase (2SOD), whose field steers superoxide to the copper; acetylcholinesterase (1ACJ), with a field along its gorge; DNA and the proteins that bind it.
- **Has to be honest about:** the potential is Coulomb's law with a simple dielectric, not a solution of the Poisson–Boltzmann equation. The sparks show a direction, not something that really flows.

## 2. Sharp where certain

What is well known stays crisp, and what is uncertain dissolves into fuzz.

- **Teaches:** a structure is a model with error bars. Students rarely see them.
- **Data:** B-factors for crystals, pLDDT for AlphaFold models, and the spread of the models in an NMR ensemble. All of it is in the files already.
- **Has to be honest about:** these three aren't the same thing. A high B-factor can be movement or a poor fit, and pLDDT is a prediction of an error.

## 3. Hollows as light

Built in December 2026. Try `hollows` on 1FQY or 7AHL, `hollows resn MK1` on 1HSG, and `hollows resn THA` on 1ACJ.

The empty space inside a protein fills with glowing mist.

- **Teaches:** the part of a protein that matters is often the part that isn't there.
- **Good examples:** the pore of a potassium channel (1BL8), the way of water through aquaporin (1J4N), the pocket that a drug sits in (1HSG).
- **Needs:** finding hollows. A place counts if a water molecule fits there and there are walls in at least four of five directions.

## 4. Exploded view

A complex drifts apart into its chains, like an engineering drawing, and comes back together.

- **Teaches:** quaternary structure: what the parts are and which faces touch.
- **Good examples:** haemoglobin (4HHB), the shell of a virus, ATP synthase, the proteasome.
- **Needs:** a way out for each chain that doesn't go through its neighbours, and a slider.

## 5. Only the bonds

The atoms vanish, and only hydrogen bonds and other contacts remain, as glowing threads.

- **Teaches:** what holds a fold together. Helices show up as ladders and sheets as lattices.
- **Good examples:** ubiquitin (1UBQ), silk, a TIM barrel, B-DNA (1BNA).

## 6. True colours

Lamps shine in the colour that the molecule really has.

- **Teaches:** why blood is red and leaves are green: the colour belongs to one small group inside a large protein.
- **Good examples:** green fluorescent protein (1EMA) lit from inside its barrel, haem, retinal in rhodopsin (1F88), chlorophyll in a photosystem (1JB0).
- **Has to be honest about:** glowing and being coloured are different. GFP gives off light, and haem only takes some away.

## 7. Sliced

A cut through the protein with its faces filled in, as in a drawing of anatomy, which slides through the molecule.

- **Teaches:** how tightly a protein is packed, and where it isn't.
- **Good examples:** channels, porins and barrels.

## 8. Shiver

Atoms move by as much as their B-factors say, and floppy loops smear like a photograph with a long exposure.

- **Teaches:** proteins are never still, and some parts less than others.
- **Has to be honest about:** B-factors say how far atoms are from their place on average, not how they move together.

## Smaller ideas from before

- A lens that clears the surface around the pointer.
- Glowing contours at a distance from a ligand, like the lines on a map.
- One style that grows into another.
- A surface unrolled onto the page, like a globe onto a map.
- The four levels of structure, one after another, for the same protein.

## Built already

| View | Command | Since |
|---|---|---|
| Lit from within | `lamp` | December 2026 |
| Whole-scene looks: neon, painting, glass | `look` | December 2026 |
| Close-up lens | `lens` | December 2026 |
| Shapes in motion, with ligands that come and go | `morph` | December 2026 |
| Density as mist | `contour mist` | December 2026 |
| Field lines | `field` | December 2026 |
| Hollows as light | `hollows` | December 2026 |
