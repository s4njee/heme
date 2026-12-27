import { createStructureRepresentationParams } from 'molstar/lib/mol-plugin-state/helpers/structure-representation-params';
import type { PluginStateObject as SO } from 'molstar/lib/mol-plugin-state/objects';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { setSubtreeVisibility } from 'molstar/lib/mol-plugin/behavior/static/state';
import type { PluginContext } from 'molstar/lib/mol-plugin/context';
import { type Structure, StructureElement } from 'molstar/lib/mol-model/structure';
import type { StateObjectSelector } from 'molstar/lib/mol-state';
import { Color } from 'molstar/lib/mol-util/color';
import { type DrawingOptions, EngineError, type Representation } from '../../types';
import { Atoms } from '../structure/atoms';
import { labelledIn } from '../structure/labels';
import { atomsFlagged } from '../structure/carry-over';
import { drawable, loneAtoms } from '../structure/drawable';
import { AtomColorThemeProvider } from './color-theme';
import { type Finish, isSameFinish } from './finish';
import { styleOf } from './styles';

const DimmedAtoms = StateTransforms.Representation.TransparencyStructureRepresentation3DFromBundle;

type StructureCell = StateObjectSelector<SO.Molecule.Structure>;

interface Layer {
  /** What was asked for. Some of it can't be drawn, such as hydrogens that are hidden. */
  atoms: Atoms;
  /** Null when there is nothing to draw. */
  drawn: { component: string; representation: string; dimmed?: string } | null;
}

/** What to look at closely. */
export interface Spotlight {
  /** Everything else is dimmed. */
  readonly bright: Atoms;
  /** Drawn in sticks too, wherever they aren't already. */
  readonly sticks: Atoms;
}

/** How transparent the rest is. */
const DIMMED = 0.85;
const COVERS: ReadonlySet<Representation> = new Set([
  'cartoon',
  'ribbon',
  'surface',
  'mesh',
  'dots',
  'spheres',
  'nb_spheres',
]);

/** Readable on black, white and everything between. */
const UnitCellColor = Color(0x8a8282);

/** Draws one loaded object: a layer per representation, each covering its own set of atoms. */
export class ObjectView {
  private readonly layers = new Map<Representation, Layer>();
  private colorVersion = 0;
  private labelVersion = 0;
  private light = false;
  private unitCell: string | null = null;
  private spotlight: Spotlight | null = null;
  /** The sticks of the spotlight, which aren't something that anybody asked to show. */
  private extra: Layer | null = null;

  constructor(
    private readonly plugin: PluginContext,
    private readonly cell: StructureCell,
    private readonly root: string,
    private readonly waters: Atoms,
    private options: DrawingOptions,
    private finish: Finish,
  ) {}

  atomsIn(representation: Representation): Atoms | undefined {
    return this.layers.get(representation)?.atoms;
  }

  shown(): [Representation, Atoms][] {
    return Array.from(this.layers, ([representation, { atoms }]) => [representation, atoms]);
  }

  /** What can be seen, whichever representation it is in. */
  visible(): Atoms[] {
    return this.shown()
      .filter(([representation]) => representation !== 'labels')
      .map(([representation, atoms]) => this.drawableIn(representation, atoms))
      .filter((atoms) => !Atoms.isEmpty(atoms));
  }

  /** Make `representation` cover exactly `atoms`. */
  async setLayer(representation: Representation, atoms: Atoms): Promise<void> {
    const layer = this.layers.get(representation) ?? { atoms, drawn: null };
    if (layer.drawn && Atoms.areEqual(layer.atoms, atoms)) return;
    layer.atoms = atoms;
    if (Atoms.isEmpty(atoms)) this.layers.delete(representation);
    else this.layers.set(representation, layer);
    await this.draw(representation, layer);
    if (representation === 'sticks') await this.drawExtra();
  }

  /** Dim all but some atoms, or nothing any more. */
  async setSpotlight(spotlight: Spotlight | null): Promise<void> {
    const before = this.spotlight;
    if (!before && !spotlight) return;
    const same = (which: keyof Spotlight) =>
      before && spotlight && Atoms.areEqual(before[which], spotlight[which]);
    if (same('bright') && same('sticks')) return;
    this.spotlight = spotlight;
    await this.drawExtra();
    for (const [representation, layer] of this.layers) await this.dim(representation, layer);
  }

  private async drawExtra(): Promise<void> {
    const shown = this.layers.get('sticks')?.atoms;
    const wanted = this.spotlight?.sticks ?? Atoms.none(this.cell.data!);
    const atoms = shown ? Atoms.subtract(wanted, shown) : wanted;
    if (!this.extra && Atoms.isEmpty(atoms)) return;
    this.extra = { atoms, drawn: this.extra?.drawn ?? null };
    await this.draw('sticks', this.extra);
    if (!this.extra.drawn) this.extra = null;
  }

  /** Each layer has a note below it in Mol*'s tree that says which atoms are see-through. */
  private async dim(representation: Representation, layer: Layer): Promise<void> {
    const { drawn } = layer;
    if (!drawn || layer === this.extra) return;
    const { spotlight } = this;
    const all = Atoms.all(this.cell.data!);
    // Spheres would hide the lines to them, and pieces of a cartoon or surface would only be in the way of the sticks.
    const rest =
      spotlight && (COVERS.has(representation) ? all : Atoms.subtract(all, spotlight.bright));
    if (!rest || Atoms.isEmpty(rest)) {
      if (drawn.dimmed) await this.plugin.build().delete(drawn.dimmed).commit();
      delete drawn.dimmed;
      return;
    }
    const bundle = StructureElement.Bundle.fromLoci(rest);
    const layers = [{ bundle, value: DIMMED }];
    if (drawn.dimmed) {
      const update = this.plugin.build().to(drawn.dimmed);
      return this.commit(
        update.update(DimmedAtoms, () => ({ layers })),
        drawn.dimmed,
      );
    }
    const made = this.plugin
      .build()
      .to(drawn.representation)
      .apply(DimmedAtoms, { layers }, { state: { isGhost: true } });
    drawn.dimmed = made.ref;
    await this.commit(made, made.ref);
  }

  private *drawnLayers(): Iterable<[Representation, Layer]> {
    yield* this.layers;
    if (this.extra) yield ['sticks', this.extra];
  }

  /** The labels' texts are different now. */
  async refreshLabels(): Promise<void> {
    this.labelVersion++;
    const layer = this.layers.get('labels');
    if (!layer) return;
    const ref = layer.drawn?.representation;
    await this.draw('labels', layer);
    if (ref && layer.drawn) await this.restyle('labels', ref);
  }

  /** The same labels are somewhere else now. */
  async moveLabels(): Promise<void> {
    this.labelVersion++;
    const drawn = this.layers.get('labels')?.drawn;
    if (drawn) await this.restyle('labels', drawn.representation);
  }

  /** The atoms whose labels can be seen. */
  labelled(): Atoms | null {
    const layer = this.layers.get('labels');
    return layer?.drawn ? this.drawableIn('labels', layer.atoms) : null;
  }

  private async restyle(representation: Representation, ref: string): Promise<void> {
    const update = this.plugin
      .build()
      .to(ref)
      .update(
        StateTransforms.Representation.StructureRepresentation3D,
        (old) => void Object.assign(old, this.paramsOf(representation)),
      );
    await this.commit(update, ref);
  }

  async setOptions(options: DrawingOptions): Promise<void> {
    const before = this.options;
    this.options = options;
    const refilter =
      options.hydrogens !== before.hydrogens || options.alternate !== before.alternate;
    for (const [representation, layer] of this.drawnLayers()) {
      const [style, old] = [options, before].map((o) =>
        styleOf(representation, o, this.light, this.finish),
      );
      const same = JSON.stringify(style) === JSON.stringify(old);
      if (!same && layer.drawn) await this.restyle(representation, layer.drawn.representation);
      if (refilter) await this.draw(representation, layer);
    }
  }

  private async draw(representation: Representation, layer: Layer): Promise<void> {
    const atoms = this.drawableIn(representation, layer.atoms);
    if (Atoms.isEmpty(atoms)) {
      if (layer.drawn) await this.plugin.build().delete(layer.drawn.component).commit();
      layer.drawn = null;
      return;
    }
    const params = StructureElement.Bundle.fromLoci(atoms);
    if (layer.drawn) {
      const update = this.plugin
        .build()
        .to(layer.drawn.component)
        .update(StateTransforms.Model.StructureComponent, (old) => {
          old.type = { name: 'bundle', params };
        });
      return this.commit(update, layer.drawn.representation);
    }
    const component = this.plugin
      .build()
      .to(this.cell)
      .apply(StateTransforms.Model.StructureComponent, {
        type: { name: 'bundle', params },
        nullIfEmpty: true,
        label: representation,
      });
    const drawn = component.apply(
      StateTransforms.Representation.StructureRepresentation3D,
      this.paramsOf(representation),
    );
    layer.drawn = { component: component.ref, representation: drawn.ref };
    await this.commit(drawn, drawn.ref);
    if (this.spotlight) await this.dim(representation, layer);
  }

  /** Mol* keeps quiet about a representation that failed, so ask. */
  private async commit(update: { commit(): Promise<unknown> }, ref: string): Promise<void> {
    await update.commit();
    const cell = this.plugin.state.data.cells.get(ref);
    if (cell?.status !== 'error') return;
    throw new EngineError('drawing-failed', `Heme couldn’t draw that: ${cell.errorText}`);
  }

  private drawableIn(representation: Representation, atoms: Atoms): Atoms {
    // These follow the chain rather than its atoms, and would break where one is missing.
    if (representation === 'cartoon' || representation === 'ribbon') return atoms;
    const possible = drawable(atoms, this.options);
    switch (representation) {
      case 'nb_spheres':
        return Atoms.intersect(possible, loneAtoms(possible.structure));
      case 'surface':
      case 'mesh':
      case 'dots':
        return Atoms.subtract(possible, this.waters);
      case 'labels':
        return Atoms.intersect(possible, labelled(possible.structure));
      default:
        return possible;
    }
  }

  /** Use the colours for light backgrounds, or for dark ones. */
  async setLight(light: boolean): Promise<void> {
    if (light === this.light) return;
    this.light = light;
    await this.refreshColors();
    const labels = this.layers.get('labels')?.drawn;
    if (labels) await this.restyle('labels', labels.representation);
  }

  async setFinish(finish: Finish): Promise<void> {
    if (isSameFinish(finish, this.finish)) return;
    this.finish = finish;
    for (const [representation, { drawn }] of this.drawnLayers()) {
      if (drawn && representation !== 'labels') {
        await this.restyle(representation, drawn.representation);
      }
    }
  }

  /** Re-read the atoms' colours, without rebuilding any geometry. */
  async refreshColors(): Promise<void> {
    this.colorVersion++;
    const update = this.plugin.build();
    for (const [representation, { drawn }] of this.drawnLayers()) {
      if (!drawn || representation === 'labels') continue;
      update
        .to(drawn.representation)
        .update(StateTransforms.Representation.StructureRepresentation3D, (old) => {
          old.colorTheme = this.paramsOf(representation).colorTheme;
        });
    }
    await update.commit();
  }

  setVisible(visible: boolean): void {
    setSubtreeVisibility(this.plugin.state.data, this.root, !visible);
  }

  /** Draw the box that repeats to build the crystal. */
  async setUnitCell(visible: boolean): Promise<void> {
    if (visible === (this.unitCell !== null)) return;
    if (this.unitCell) {
      await this.plugin.build().delete(this.unitCell).commit();
      this.unitCell = null;
      return;
    }
    const drawn = this.plugin
      .build()
      .to(this.root)
      .apply(StateTransforms.Representation.ModelUnitcell3D, {
        cellColor: UnitCellColor,
        cellScale: 1.5,
      });
    this.unitCell = drawn.ref;
    await drawn.commit();
  }

  hasUnitCell(): boolean {
    return this.unitCell !== null;
  }

  async remove(): Promise<void> {
    this.layers.clear();
    this.extra = null;
    await this.plugin.build().delete(this.root).commit();
  }

  private colorTheme(representation: Representation) {
    const byResidue = representation === 'cartoon' || representation === 'ribbon';
    const { light, colorVersion: version } = this;
    return { name: AtomColorThemeProvider.name, params: { version, byResidue, light } };
  }

  private paramsOf(representation: Representation) {
    const {
      type,
      typeParams: usual,
      size,
      color,
    } = styleOf(representation, this.options, this.light, this.finish);
    const typeParams =
      representation === 'labels' ? { ...usual, version: this.labelVersion } : usual;
    const params = createStructureRepresentationParams(this.plugin, this.cell.data, {
      type: type as never,
      typeParams: typeParams as never,
      ...(size ? { size: size as never } : {}),
    });
    if (color !== undefined) {
      return { ...params, colorTheme: { name: 'uniform', params: { value: Color(color) } } };
    }
    return { ...params, colorTheme: this.colorTheme(representation) };
  }
}

function labelled(structure: Structure): Atoms {
  const flags = new Uint8Array(structure.models[0]!.atomicHierarchy.atoms._rowCount);
  for (const atom of labelledIn(structure.models[0]!)) flags[atom] = 1;
  return atomsFlagged(structure, flags);
}
