<div align="center">

# Heme

**A protein viewer for the web, with PyMOL’s commands and help for biochemistry students.**

[![Live demo](https://img.shields.io/badge/demo-heme--3mu.pages.dev-e5484d?logo=cloudflarepages&logoColor=white)](https://heme-3mu.pages.dev)
[![CI](https://github.com/s4njee/heme/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/s4njee/heme/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![SolidJS](https://img.shields.io/badge/SolidJS-2-2c4f7c?logo=solid&logoColor=white)](https://www.solidjs.com)
[![Mol\*](https://img.shields.io/badge/Mol*-5.14-4a9ff0)](https://molstar.org)
[![Node](https://img.shields.io/badge/Node-%E2%89%A5%2022.12-5fa04e?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-8a8a8a)](LICENSE)

[Try it](https://heme-3mu.pages.dev) · [User guide](docs/guide.md) · [Commands](docs/commands.md) · [Selections](docs/selections.md) · [Plan](plan.md)

<img src="docs/images/overview.png" alt="Human haemoglobin as a cartoon coloured by chain, with its sequence and the command log below" width="900">

</div>

Heme takes a student from “I have a PDB ID” to “I understand this structure and have a figure for my lab report”. It runs entirely in the browser: nothing to install, no account, and files from your computer never leave it.

## Features

- **Open anything.** PDB entries by name or ID, AlphaFold models by UniProt accession, ligands, and your own PDB, mmCIF, BinaryCIF, SDF, MOL and MOL2 files.
- **Use what you know from PyMOL.** `show`, `color`, `select`, `align`, `distance`, `png` and many more, with PyMOL’s selection language. Every click writes its command to the log, so the interface teaches the commands.
- **Look closely.** Cartoons, sticks, surfaces, meshes and labels; ligand close-ups with their interactions; interfaces, Ramachandran plots, contact maps, surface area and superposition with RMSD.
- **See the evidence.** Electron density for crystal structures and cryo-EM maps, with a verdict on how well they support a ligand. Unit cells, crystal neighbours and biological assemblies.
- **Learn.** Ten guided tours, a glossary behind every technical word, plain-language notes on what can be trusted at a given resolution, functional sites from UniProt, and lessons of your own with questions.
- **Make figures and share.** Pictures at journal sizes, movies, captions and citations. A link holds the whole view, with nothing uploaded.

| Electron density around a ligand | Guided tours |
|---|---|
| <img src="docs/images/density.png" alt="The heme of myoglobin inside its electron density, beside the density panel"> | <img src="docs/images/tour.png" alt="The first step of the tour about carrying oxygen, showing myoglobin with its heme lit up"> |

## Quick start

Open [heme-3mu.pages.dev](https://heme-3mu.pages.dev), pick Hemoglobin, and type these in the command line one at a time:

```text
as surface
color by hydrophobicity
focus resn HEM and chain A
undo
```

A link can open an entry directly, as in [heme-3mu.pages.dev/#/4hhb](https://heme-3mu.pages.dev/#/4hhb). The [user guide](docs/guide.md) covers the rest.

## Development

You need Node 22.12 or later and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/s4njee/heme.git
cd heme
pnpm install
pnpm dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `pnpm check` | Types, lint, formatting and unit tests |
| `pnpm test:e2e` | Browser tests against the production build. Needs `pnpm exec playwright install --no-shell chromium` once. |
| `pnpm build` | The production build, in `dist/`: static files that any host can serve |
| `pnpm gallery` | Redraws the start screen’s pictures. Needs `pnpm dev` running. |
| `pnpm measure` | Load and frame times of the production build. Run `pnpm build` first. With `--heme`, our own renderer draws. |
| `pnpm compare` | Draws the same scenes with Mol\* and with our own renderer, side by side. Run `pnpm build` first. |

To update the public site, run `pnpm build`, then `pnpm dlx wrangler pages deploy dist --project-name heme --branch main`. For the first minutes a new file can be missing there. Heme waits and asks again: the script in `index.html` does that at the start, and `src/files.ts` for what loads later.

### How it is built

Every action, clicked or typed, is a command on one bus, which gives undo, the log, sessions and share links from the same idea. Only `src/engine/molstar/` knows about Mol\*; the rest of the app talks to an `Engine` interface. Heme draws with a WebGPU renderer of its own, whose code is in `src/engine/gpu/`. Mol\* draws where a browser has no WebGPU, or if you choose it under *View options → Drawing*. Ours can do what Mol\* can’t: `lamp` lets a ligand light its pocket from within, `look` draws everything as neon, a painting or glass, `lens` blurs what isn’t in focus (both are on at first), and `contour mist` shows electron density as a glowing cloud.

```text
src/
  engine/      The Engine interface, and Mol* behind it
  commands/    The commands, their parser and help
  selection/   PyMOL’s selection language
  analysis/    Interactions, plots and tables
  learn/       Tours, glossary, notes and amino acids
  data/        Clients for the public databases
  state/, ui/  The app’s state and its Solid components
```

## Documentation

- [User guide](docs/guide.md): what you can do, and how
- [Commands](docs/commands.md): every command and setting, and what differs from PyMOL
- [Selections](docs/selections.md): how to say which atoms you mean
- [Plan](plan.md): what is built and what comes next
- [Spike report](docs/spike-m0.md): measurements, and what we learned about Mol\*
- [Renderer backlog](backlog-renderer.md): our own renderer, what works and what comes next

## Data and credits

Heme is built on [Mol\*](https://molstar.org) and reads structures and maps from [RCSB PDB](https://www.rcsb.org), [PDBe and EMDB](https://www.ebi.ac.uk), [AlphaFold DB](https://alphafold.ebi.ac.uk) and [UniProt](https://www.uniprot.org). If you publish a figure, cite the structure and Mol\*: `cite` in Heme writes both.

PyMOL is a trademark of Schrödinger, LLC; Heme is an independent project and is not affiliated with it.

## Licence

[MIT](LICENSE). The Inter and Open Mono typefaces that come with it are under the SIL Open Font License, in [public/licenses](public/licenses).
