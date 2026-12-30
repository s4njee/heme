import { MOST_LAMPS } from '../gpu/drawable';
import {
  Bond,
  type ElementIndex,
  StructureProperties as Props,
  type Model,
  Structure,
  StructureElement,
  StructureSymmetry,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import { EmptyLoci, EveryLoci, isEmptyLoci, type Loci } from 'molstar/lib/mol-model/loci';
import type { ClickEvent } from './render/pointer';
import type { PluginContext } from 'molstar/lib/mol-plugin/context';
import { Mat4, Vec3 as MolVec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { PluginStateObject } from 'molstar/lib/mol-plugin-state/objects';
import type { StateObjectSelector } from 'molstar/lib/mol-state';
import { SecondaryStructureProvider } from 'molstar/lib/mol-model-props/computed/secondary-structure';
import { DSSPComputationParams } from 'molstar/lib/mol-model-props/computed/secondary-structure/dssp';
import { Task } from 'molstar/lib/mol-task';
import { CameraHelperParams } from 'molstar/lib/mol-canvas3d/helper/camera-helper';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { Color } from 'molstar/lib/mol-util/color';
import { MarkerAction } from 'molstar/lib/mol-util/marker-action';
import { SelectionError } from '../../selection/parser';
import { expressionFor, value } from '../../selection/pick';
import { isLight } from '../color';
import { densityLegend } from '../density';
import { fieldLegend } from '../field';
import { hollowsLegend } from '../hollows';
import { interactionLegend } from '../interactions';
import { Emitter } from '../emitter';
import {
  type AlignMethod,
  type AppearanceLayer,
  type AtomFormat,
  type AtomInfo,
  type Axis,
  BACKBONE_KINDS,
  type CaptureOptions,
  type CapturedImage,
  type CameraView,
  type ClipMode,
  type Coloring,
  type ComparisonSummary,
  CONTACT_KINDS,
  type Mutation,
  type ResidueFacts,
  type ResidueRef,
  type Rotamer,
  type ContactKind,
  type DashOptions,
  DEFAULT_DRAWING,
  type Disulfide,
  type DistanceMap,
  type DrawingOptions,
  type Engine,
  EngineError,
  type EngineEvents,
  type EngineOptions,
  type EnsembleFit,
  type DensityChange,
  type DensityRequest,
  type DensitySite,
  type DensitySummary,
  type Experiment,
  type FilmOptions,
  type FocusSummary,
  type FocusTarget,
  type ComponentFacts,
  type EntryFacts,
  type InteractionEnd,
  type FlatDrawing,
  type Interaction,
  type InteractionKind,
  type InteractionSummary,
  type LabelPart,
  type Legend,
  type LigandDiagram,
  type MeasuredValue,
  type MeasureMode,
  type MeasurementKind,
  type MeasurementSummary,
  type ObjectSummary,
  type Origin,
  type Representation,
  REPRESENTATIONS,
  type ResidueArea,
  type ResidueFluctuation,
  type ResidueSummary,
  type FieldSummary,
  type HollowsSummary,
  type Rgb,
  type SelectionSummary,
  type SequenceChain,
  type SequenceLook,
  type Shot,
  type Snapshot,
  type StructureSource,
  type Superposition,
  type Torsions,
  type Vec3,
  type ViewOptions,
  type ViewState,
  type LampSummary,
  type MorphSummary,
} from '../types';
import { Contacts, type SavedContacts } from './contacts';
import { Densities, densityNames, inFileFrame, type SavedDensities } from './densities';
import { FOLLOWS, Glides, type Mover } from './gliding';
import type { Lamps } from '../gpu/drawable';
import { CameraRig } from './render/camera';
import {
  changedTrajectory,
  copyTrajectory,
  GivenTrajectory,
  Moved,
  Remaining,
  trajectoryAlong,
} from './render/copies';
import { Controls } from './render/controls';
import {
  DEFAULT_FIELD,
  DEFAULT_HOLLOWS,
  DEFAULT_LAMP,
  DEFAULT_LENS,
  UNLIT,
  DEFAULT_SHADING,
  effectsOf,
  finishOf,
  lightingOf,
} from './render/finish';
import { between, eased, turned } from './render/flight';
import { labelLook } from './render/label-look';
import { type DrawnLabel, LabelDragging } from './render/label-dragging';
import { LIFT, SIZE } from './render/labels';
import { LETTERS, LIFT as VALUE_LIFT, MeasurementShape } from './render/measurements';
import { ObjectView } from './render/object-view';
import { createPlugin } from './render/plugin';
import { Rest, toPick } from './render/pointer';
import type { LensWanted, MistWanted, Size, Stage, StageCanvas } from './render/stage';
import { DensityShape } from './render/density';
import { compute } from './render/surface/client';
import { describeBalls, relativeArea } from './structure/accessibility';
import { peptidesIn, torsionsOf } from './structure/backbone';
import { disulfidesIn } from './structure/disulfides';
import { distancesBetween } from './structure/distance-map';
import { listOf, pathsOf, summaryOf as summaryOfSet } from './structure/interaction-sets';
import { polarAtoms } from './structure/polar';
import {
  atomsOf,
  inOrder,
  locationOf,
  type NamedPlace,
  refOf,
  type ResidueAtoms,
  residuesIn,
} from './structure/residue-list';
import { Atoms, type AtomClass, classifyAtoms, countCopies, describeAtom } from './structure/atoms';
import {
  atomsFlagged,
  carryShown,
  matchAtoms,
  type Matches,
  type Shown,
  shownIn,
} from './structure/carry-over';
import { appearanceOf } from './structure/appearance';
import { describeCharges, joinCharges } from './structure/charges';
import {
  carryComparison,
  compared,
  type Comparison,
  deviationsOf,
  summaryOf as summaryOfComparison,
  traceOf,
} from './structure/comparison';
import { composed, fitFrames, fluctuationsIn, framesOf, type Poses } from './structure/ensemble';
import { exportAtoms } from './structure/export';
import { canHydrogenate, hydrogenate } from './structure/hydrogens';
import {
  chemicalOf,
  confidenceOf,
  entryOf,
  occupancyOf,
  siteKey,
  sitesOf,
} from './structure/facts';
import { canMutate, isAminoAcid, mutateResidue, overlapsWith } from './structure/mutation';
import { rotamersOf } from './structure/sidechains';
import { drawingOf, moleculeIn } from './structure/focus';
import { contactsBetween, prepareContacts } from './structure/interactions';
import { experimentOfPdb } from './structure/experiment';
import { carryFlags, type Flags, flaggedIn, flagsOf } from './structure/flags';
import {
  applyLabels,
  carryLabels,
  describeEach,
  inFile,
  labelOf,
  offsetLabels,
  placeOf,
  restoreLabels,
  type SavedLabels,
  saveLabels,
} from './structure/labels';
import * as measuring from './structure/measurements';
import { countChains, type Path, pathBetween, presenceAt } from './structure/morph';
import { originOf, originOfPdb } from './structure/origin';
import { describeParts, type Parts, partsOf } from './structure/parts';
import {
  apply,
  carryColors,
  legendsOf,
  paintsIn,
  restoreColors,
  type SavedColors,
  saveColors,
} from './structure/colors';
import { select } from './structure/evaluate';
import {
  boundingSphere,
  extendTo,
  hasUnitCell,
  positionsOf,
  principalView,
} from './structure/geometry';
import type { FieldLines } from './structure/field-lines';
import type { Hollows } from './structure/hollows';
import { wallsOf } from './structure/walls';
import { atomsOfLamps, type Lamp, lampsIn } from './structure/lamps';
import { linkPolymers, linksIn } from './structure/links';
import { componentsAmong, visit, type Visits } from './structure/guests';
import {
  letterOf,
  markPredicted,
  moleculeType,
  parentOf,
  secondaryStructure,
} from './structure/residues';
import { followsState, type Part, preparePaint, type Range } from './structure/schemes';
import { measure, NamedSelections, type SavedSelections } from './structure/selections';
import { compareAtoms, fitBySequence, fitByStructure, fitInOrder } from './structure/superposition';
import { matesNear } from './structure/symmetry';
import { isSameSequence, lookOf, type Sequences, sequencesOf } from './structure/sequence';
import { type StaticSummary, summarize, titleOfPdb } from './structure/summary';

type Trajectory = StateObjectSelector<PluginStateObject.Molecule.Trajectory>;

/** A file that was read, and everything that can be drawn from it. */
interface Source {
  readonly name: string;
  /** Mol*'s reference to the file; deleting it deletes all that was made from it. */
  readonly data: string;
  readonly trajectory: Trajectory;
  readonly states: number;
  /** For formats whose title Mol* doesn't read. */
  readonly title: string;
  readonly experiment: Experiment | null;
  readonly origin: Origin | null;
  /** Where its states were put, if they were fitted on one of them. */
  readonly poses?: Poses | undefined;
  /** For a movement that was worked out from two structures. */
  readonly path?:
    (Path & Visits & { readonly between: readonly [from: string, to: string] }) | undefined;
}

/** Without being asked to, only ligands with at least this many atoms shine. */
const SMALLEST_LAMP = 9;

/** Up to so many atoms, what comes on the way of a movement is drawn as spheres. */
const FEW = 3;

const overlaps = (some: Atoms | null | undefined, others: Atoms) =>
  !!some && !Atoms.isEmpty(Atoms.intersect(some, others));

/** What stands where others have the experiment that they come from. */
const CALCULATED: Experiment = { method: 'Calculated', resolution: null };

/** Atoms by their numbers in the model of an object. */
interface Owner {
  readonly id: number;
  readonly atoms: readonly number[];
}

/** One state of a source, as listed in the file or built into an assembly. */
interface Drawn {
  readonly state: number;
  readonly assembly: string | null;
  /** What is left of the model, if atoms were taken away for good. */
  readonly kept: Flags | null;
  /** How all states lie compared to the file, if they were fitted onto something. */
  readonly matrix: Mat4 | null;
  /** Whether helices and strands come from the coordinates, and not from the file. */
  readonly assigned: boolean;
  readonly structure: Structure;
  readonly classes: Record<AtomClass, Atoms>;
  readonly summary: StaticSummary;
  readonly view: ObjectView;
}

/** Another state that is drawn along with the current one, and does whatever that does. */
interface Other extends Drawn {
  /** For each atom of its model, the same one in the current state's. */
  readonly matches: Matches;
}

interface LoadedObject extends Source, Drawn {
  /** Stays the same whatever it is called and shows. */
  readonly id: number;
  /** What was drawn of atoms that the current assembly leaves out. */
  readonly shown: Shown;
  readonly parts: Parts;
  readonly allStates: boolean;
  readonly others: readonly Other[];
  enabled: boolean;
  /** Goes back and forth between its states. */
  moving?: boolean;
  /** Between two states, counting from 1. */
  place?: number;
  drawing: DrawingOptions;
  group: string | null;
  /** Whether it was on when its group was turned off. */
  wasOn?: boolean;
}

/** What to draw of a source. */
interface Wanted {
  readonly state: number;
  readonly assembly: string | null;
  readonly drawing: DrawingOptions;
  /** Only these atoms, which are of the model `from`. */
  readonly kept?: { flags: Flags; from: Model; sameCopies: boolean; matches?: Matches } | null;
  readonly matrix?: Mat4 | null;
  readonly assigned?: boolean;
}

/** Everything about an object that can change. */
interface SavedObject {
  readonly object: Readonly<LoadedObject>;
  readonly layers: ReadonlyMap<Representation, Atoms>;
  readonly unitCell: boolean;
  readonly colors: SavedColors;
  readonly labels: SavedLabels;
}

interface SavedScene extends Snapshot {
  readonly objects: readonly SavedObject[];
  readonly selections: SavedSelections;
  readonly measurements: readonly measuring.Measurement[];
  readonly contacts: SavedContacts;
  readonly densities: SavedDensities;
  readonly comparison: Comparison | null;
  readonly dashes: DashOptions;
  readonly options: ViewOptions;
  readonly drawing: DrawingOptions;
  readonly camera: CameraView;
}

/** A label that can be dragged: of an atom, or the value of a measurement. */
interface Label extends DrawnLabel {
  readonly of:
    | { readonly object: LoadedObject; readonly unit: Unit; readonly atom: ElementIndex }
    | { readonly measurement: string };
}

interface Match {
  readonly object: LoadedObject;
  readonly atoms: Atoms;
}

/** What colouring needs to know about an object. */
type Colored = Pick<LoadedObject, 'name' | 'states' | 'state' | 'structure' | 'summary'>;

/** Titles of PDB files from the AlphaFold database, of ESMFold's, and of what Heme fetches. */
const PREDICTED = /^(alphafold|esmfold)\b|, predicted by alphafold$/i;

/** Why a scheme had no effect: “Nothing here …”. */
const LACKING: Partial<Record<Coloring['kind'], string>> = {
  domain: 'is protein, so there are no domains',
  copy: 'is repeated. Choose a biological assembly first',
  state: 'has more than one state',
  ss: 'is protein, so there are no helices or strands',
  residue_type: 'is a known amino acid or nucleotide',
  polarity: 'is a known amino acid',
  charge: 'is a known amino acid or nucleotide',
  hydrophobicity: 'is an amino acid that the Kyte–Doolittle scale covers',
  electrostatic: 'has a potential: water is left out',
  deviation: 'was aligned with something else. Use align or super first',
};

function neededFor(coloring: Coloring): string | undefined {
  if (coloring.kind !== 'spectrum') return LACKING[coloring.kind];
  if (coloring.perChain) return 'is a chain of protein or nucleic acid';
  return coloring.property === 'hydrophobicity' ? LACKING.hydrophobicity : undefined;
}

/** More atoms than this, over all states, would take too long to draw at once. */
const MOST_ATOMS_AT_ONCE = 500_000;

const VIEW_CHANGE_MS = 350;
/** A map of more residues than this would have millions of dots. */
const MOST_MAPPED = 1500;
/** Of the lines for interactions, in ångströms. */
const INTERACTION_DASHES = { length: 0.18, radius: 0.08 };
/** What the interactions of the focus are called. */
const FOCUS = 'focus';
/** Objects that `symexp` can make at once. */
const MOST_MATES = 60;
/** Graphics cards draw no larger pictures than this, in pixels. */
const LARGEST_PICTURE = 8192;
/** Room left around a selection that is fitted to the view, in ångströms. */
const MARGIN = 4;

const AXES = PD.getDefaultValues(CameraHelperParams).axes.params;

const MOTIONS = {
  still: { name: 'off', params: {} },
  rock: { name: 'rock', params: { speed: 0.2, angle: 20, axis: MolVec3.create(0, -1, 0) } },
  spin: { name: 'spin', params: { speed: 0.06, axis: MolVec3.create(0, -1, 0) } },
} as const;

export class MolstarEngine implements Engine {
  private readonly loaded = new Map<string, LoadedObject>();
  private readonly events = new Emitter<EngineEvents>();
  private readonly teardown: (() => void)[] = [];

  /** The files that are still in Mol*'s state, by their references. */
  private readonly sources = new Set<string>();
  /** Snapshots that someone can still go back to. They need the files of what was removed. */
  private readonly held = new Set<SavedScene>();
  private nextId = 1;
  private measured: readonly measuring.Measurement[] = [];
  /** What is drawn of each measurement, and from what. */
  private readonly shapes = new Map<string, { ref: string }>();
  private dashOptions = measuring.DEFAULT_DASHES;
  /** Done once the measurements are drawn as they should be. */
  private measuring: Promise<void> = Promise.resolve();
  /** What is about to be measured, or null while nothing is. */
  private marked: readonly measuring.Corner[] | null = null;
  private dragging: LabelDragging<Label> | null = null;
  private readonly contacts = new Contacts({
    objects: () => [...this.loaded.values()],
    run: (name, work) => this.plugin.runTask(Task.create(name, work)),
    areas: (job) => compute('area', job),
  });
  private readonly maps: Densities;
  /** For each structure, what solvent reaches of its atoms, by unit. */
  private comparing: Comparison | null = null;
  /** What was said about it last, for as long as nothing changes. */
  private comparisonSaid: { of: readonly unknown[]; summary: ComparisonSummary | null } | null =
    null;
  private readonly reached = new WeakMap<Structure, Promise<Map<number, Map<number, number>>>>();
  private readonly named = new NamedSelections();
  private readonly glides: Glides;
  private readonly rig: CameraRig;
  private readonly controls: Controls;
  private viewOptions: ViewOptions;
  /** Whether there may be lamps. */
  private lit = false;
  /** Where lamps are and what the lens is on, before anything moves, and what they go along with. */
  private lampsNow: (Lamps & { readonly owners: readonly Owner[] }) | null = null;
  private lensNow: (LensWanted & { readonly owners: readonly Owner[] }) | null = null;
  /** The lines of the electric field, and what they were found for. */
  private fieldNow: {
    readonly structures: readonly Structure[];
    readonly near: readonly Atoms[] | null;
    readonly found: Promise<FieldLines | null>;
    lines: FieldLines | null;
  } | null = null;
  private fieldShown = '';
  private hollowsNow: {
    readonly structures: readonly Structure[];
    readonly near: readonly Atoms[] | null;
    readonly width: number;
    readonly found: Promise<Hollows | null>;
    hollows: Hollows | null;
  } | null = null;
  private hollowsShown = '';
  /** Mist of density maps, and that which fills hollows. */
  private mists: { maps: readonly MistWanted[]; hollows: readonly MistWanted[] } = {
    maps: [],
    hollows: [],
  };
  /** For objects that are still to come. */
  private usual = DEFAULT_DRAWING;
  private highlighted: { atoms: Atoms; everywhere: Atoms[] } | null = null;
  /** Whether the highlight is for `point`, and not for what is under the pointer. */
  private pointing = false;
  private readonly sequenced = new Map<string, Sequences>();
  /** The change that `mutate` made last, for the panel to report. */
  private lastMutation: Mutation | null = null;
  /** What a mutated residue was before, and what its side chain did then (E13-S10). */
  private readonly mutated = new Map<
    string,
    { readonly from: string; readonly interactions: readonly Interaction[] }
  >();
  private lastClick: ClickEvent | null = null;
  /** Whether a picture has been taken, which needs some preparation once. */
  private captured = false;

  static async create(host: HTMLElement, options: EngineOptions): Promise<MolstarEngine> {
    let engine: MolstarEngine | null = null;
    const lost = () => engine?.events.emit('context', 'lost');
    const { plugin, stage } = await createPlugin(host, options, lost);
    return (engine = new MolstarEngine(plugin, stage, host, options));
  }

  private constructor(
    private readonly plugin: PluginContext,
    private readonly stage: Stage,
    private readonly host: HTMLElement,
    private readonly options: EngineOptions,
  ) {
    this.maps = new Densities(
      {
        objects: () =>
          Array.from(this.loaded.values(), (object) => ({
            id: object.id,
            name: object.name,
            enabled: object.enabled,
            place: placeInScene(object),
          })),
        contour: (job) => compute('contour', job),
        draw: async (contour, place, color) => {
          const shape = this.plugin
            .build()
            .toRoot()
            .apply(DensityShape, { contour, place, color: Color(color) });
          await shape.commit();
          return shape.ref;
        },
        discard: (ref) => this.discard(ref),
        mist: stage.hasMist ? (job) => compute('mist', job) : null,
        setMists: (maps) => this.setMists({ maps }),
      },
      options.palette,
    );
    this.glides = new Glides({
      stage,
      mover: (id) => this.moverOf(id),
      drawState: (id, state) => this.drawOnTheWay(id, state),
      seconds: () => this.viewOptions.moveSeconds,
      moved: (mover, place) => this.moved(mover, place),
    });
    this.rig = new CameraRig(this.canvas(), () => this.events.emit('view', this.view()));
    this.controls = new Controls(this.canvas(), this.rig);
    this.viewOptions = {
      projection: 'perspective',
      fieldOfView: 45,
      fog: true,
      axes: false,
      motion: 'still',
      background: options.background,
      mouseMode: options.mouseMode,
      granularity: 'residue',
      legend: true,
      frameRate: 10,
      moveSeconds: 4,
      sequence: options.sequence,
      ...DEFAULT_SHADING,
      ...DEFAULT_LAMP,
      ...DEFAULT_LENS,
      ...(stage.hasLamps ? {} : UNLIT),
      ...DEFAULT_FIELD,
      ...DEFAULT_HOLLOWS,
      ...(options.still ? { fieldSpeed: 0 } : {}),
      art: 'none',
      opaquePictures: true,
    };
    this.shade(this.viewOptions);
    this.controls.setMode(options.mouseMode);
    this.setHighlightColor();

    const { interaction } = plugin.behaviors;
    const rest = new Rest(host, () => this.hover(EmptyLoci));
    const hover = interaction.hover.subscribe(({ current, page }) => {
      rest.cancel();
      this.hover(current.loci);
      if (!isEmptyLoci(current.loci) || !page) return;
      rest.then(async (isStill) => {
        const loci = await this.stage.lookAgain(page);
        if (!isEmptyLoci(loci) && isStill()) this.hover(loci);
      });
    });
    const click = interaction.click.subscribe((event) => void this.click(event, host));
    const lost = () => this.events.emit('context', 'lost');
    const restored = () => this.events.emit('context', 'restored');
    // Context events don't bubble, so catch them on the way down to Mol*'s canvas.
    host.addEventListener('webglcontextlost', lost, true);
    host.addEventListener('webglcontextrestored', restored, true);
    this.teardown.push(
      () => hover.unsubscribe(),
      () => rest.dispose(),
      () => click.unsubscribe(),
      () => this.controls.dispose(),
      () => this.glides.dispose(),
      () => this.dragging?.dispose(),
      () => this.rig.dispose(),
      () => host.removeEventListener('webglcontextlost', lost, true),
      () => host.removeEventListener('webglcontextrestored', restored, true),
    );
  }

  on<K extends keyof EngineEvents>(event: K, listener: (value: EngineEvents[K]) => void) {
    return this.events.on(event, listener);
  }

  async load(
    name: string,
    source: StructureSource,
    onDrawing?: () => void,
  ): Promise<ObjectSummary> {
    const { builders } = this.plugin;
    const text = source.format === 'bcif' ? '' : new TextDecoder().decode(source.data);
    const data = await builders.data.rawData({ data: text || source.data, label: name });
    const isFirst = this.loaded.size === 0;
    if (this.membersOf(name)) throw taken(name, 'group');
    this.measured = this.measured.filter((one) => one.name !== name);
    this.contacts.remove(name);
    this.maps.remove(name);
    // What comes next is there to be looked at.
    this.contacts.endFocus();
    this.named.delete(name);
    try {
      const format = source.format === 'bcif' ? 'mmcif' : source.format;
      const trajectory = await builders.structure.parseTrajectory(data, format);
      const read: Source = {
        name,
        data: data.ref,
        trajectory,
        states: trajectory.data?.frameCount ?? 1,
        title: source.title ?? (source.format === 'pdb' ? titleOfPdb(text) : ''),
        experiment: source.format === 'pdb' ? experimentOfPdb(text) : null,
        origin: source.format === 'pdb' ? originOfPdb(text) : null,
      };
      const drawing = this.usual;
      const drawn = await this.draw(read, { state: 1, assembly: null, drawing });
      onDrawing?.();
      await this.applyDefaultStyle({ ...read, ...drawn });
      const previous = this.loaded.get(name);
      this.named.forget(name);
      this.add({ ...read, ...drawn, drawing, group: previous?.group ?? null });
      if (previous) await this.withdraw(previous);
    } catch (cause) {
      await this.discard(data.ref);
      throw new EngineError(
        'unreadable-structure',
        `Heme couldn’t read “${name}”. The file may be damaged, or not hold a structure.`,
        { cause },
      );
    }
    this.fit([this.get(name)], isFirst ? 0 : VIEW_CHANGE_MS);
    await this.settle();
    return this.objects().find((o) => o.name === name)!;
  }

  async remove(name: string): Promise<void> {
    const selection = this.selectionCalled(name);
    if (selection && this.named.delete(selection)) return this.selectionsChanged();
    if (this.measurementCalled(name)) {
      this.measured = this.measured.filter((one) => !isCalled(one, name));
      return this.settle();
    }
    if (this.contacts.called(name)) {
      this.contacts.remove(name);
      return this.settle();
    }
    if (this.maps.called(name)) {
      this.maps.remove(name);
      return this.settle();
    }
    const object = this.get(name);
    this.loaded.delete(object.name);
    this.glides.forget(object.id);
    this.named.forget(object.name);
    await this.withdraw(object);
    await this.settle();
  }

  /** Take away what is drawn of an object, and its file unless undoing could need that. */
  private async withdraw(object: LoadedObject): Promise<void> {
    this.measured = measuring.carryGroups(this.measured, object.id, null);
    this.contacts.carry(object.id, null, null);
    this.maps.forget(object.id);
    this.comparing = carryComparison(this.comparing, object.id, null);
    for (const view of viewsOf(object)) await view.remove();
    await this.contacts.refresh();
    await this.sweep();
  }

  /** Forget the files that nothing needs any more. */
  private async sweep(): Promise<void> {
    const needed = new Set(Array.from(this.loaded.values(), ({ data }) => data));
    for (const { objects } of this.held) for (const { object } of objects) needed.add(object.data);
    for (const ref of [...this.sources]) {
      if (needed.has(ref)) continue;
      this.sources.delete(ref);
      await this.discard(ref);
    }
  }

  /** Put an object in the list, in place of the one that has its name. */
  private add(
    object: Source & Drawn & Pick<LoadedObject, 'drawing' | 'group'>,
    shown: Shown = new Map(),
  ): void {
    const parts = partsOf(object.structure, object.classes);
    this.sources.add(object.data);
    this.loaded.set(object.name, {
      ...object,
      id: this.nextId++,
      shown,
      parts,
      enabled: true,
      allStates: false,
      others: [],
    });
  }

  async create(
    name: string,
    selection: string,
    { move = false, state }: { move?: boolean; state?: number } = {},
  ): Promise<ObjectSummary> {
    const { object, atoms } = this.matchOne(selection, 'make an object from');
    if (state !== undefined) checkState(object, state);
    if (this.membersOf(name)) throw taken(name, 'group');
    const wanted = name.toLowerCase();
    const previous = [...this.loaded.values()].find((one) => one.name.toLowerCase() === wanted);
    const called = previous?.name ?? name;
    if (this.measurementCalled(name)) throw taken(name, 'measurement');
    if (this.contacts.called(name)) throw taken(name, 'interactions');
    if (this.maps.called(name)) throw taken(name, 'density map');

    const trajectory = await this.give(copyTrajectory(object.trajectory.data!, state));
    const source: Source = {
      name: called,
      title: object.title,
      experiment: object.experiment,
      origin: object.origin,
      data: trajectory.ref,
      trajectory,
      states: state === undefined ? object.states : 1,
      poses: state === undefined ? object.poses : onlyPose(object.poses, state),
      path: state === undefined ? object.path : undefined,
    };
    const { assembly, drawing, matrix, assigned } = object;
    const from = object.structure.models[0]!;
    try {
      const drawn = await this.draw(source, {
        state: state === undefined ? object.state : 1,
        assembly,
        drawing,
        matrix,
        assigned,
        kept: { flags: flagsOf(atoms), from, sameCopies: true },
      });
      const matches = matchAtoms(from, drawn.structure.models[0]!);
      const shown = matches ? await this.dress(source, object, drawn, matches) : undefined;
      if (!matches) await this.applyDefaultStyle({ ...source, ...drawn });
      const selected = this.selectionCalled(name);
      if (selected) this.named.delete(selected);
      this.named.forget(called);
      this.add({ ...source, ...drawn, drawing, group: previous?.group ?? null }, shown);
    } catch (cause) {
      await this.discard(trajectory.ref);
      throw cause;
    }
    if (previous) await this.withdraw(previous);
    if (move && previous !== object) await this.take(object, atoms);
    await this.settle();
    return this.objects().find((one) => one.name === called)!;
  }

  /** Put a trajectory that was made here where Mol* can draw it. */
  private give(trajectory: NonNullable<Trajectory['data']>): Promise<Trajectory> {
    return this.plugin.build().toRoot().apply(GivenTrajectory, { trajectory }).commit();
  }

  /** The atoms of a selection, if they are all of one object. */
  private matchOne(selection: string, what: string): Match {
    const [first, ...more] = this.matchSome(selection) as [Match, ...Match[]];
    if (more.length === 0) return first;
    const names = [first, ...more].map(({ object }) => `“${object.name}”`);
    throw new EngineError(
      'several-objects',
      `That selects atoms of ${names.join(' and ')}. Heme can ${what} only one at a time.`,
    );
  }

  async assignSecondary(name: string): Promise<{ helix: number; strand: number }> {
    if (!this.get(name).assigned) await this.redraw(this.get(name), { assigned: true });
    const found = { helix: 0, strand: 0 };
    const { structure } = this.get(name);
    const seen = new Set<string>();
    Atoms.forEachLocation(Atoms.all(structure), (location) => {
      const { unit, element } = location;
      if (!('residueIndex' in unit)) return;
      const key = `${unit.id}/${unit.residueIndex[element]}`;
      if (seen.has(key)) return;
      seen.add(key);
      const kind = secondaryStructure(location);
      if (kind === 'H') found.helix++;
      else if (kind === 'S') found.strand++;
    });
    return found;
  }

  async addHydrogens(selection: string): Promise<number> {
    let added = 0;
    const matches = this.matchSome(selection);
    if (matches.some(({ object }) => object.path)) {
      throw new EngineError(
        'no-hydrogens',
        'A movement can’t be given hydrogens. Give them to its two ends, and make it again.',
      );
    }
    if (!matches.some(({ object }) => canHydrogenate(object.structure.models[0]!))) {
      throw new EngineError(
        'no-hydrogens',
        'Heme can add hydrogens only to structures from PDB and mmCIF files.',
      );
    }
    for (const { object, atoms } of matches) {
      const model = object.structure.models[0]!;
      const wanted = new Uint8Array(model.atomicHierarchy.atoms._rowCount);
      for (const copy of flagsOf(atoms).values()) {
        copy.forEach((flag, atom) => void (wanted[atom]! |= flag));
      }
      const made = await this.plugin.runTask(
        Task.create('Add hydrogens', (ctx) => hydrogenate(ctx, model, wanted)),
      );
      if (!made) continue;
      added += made.added;
      const trajectory = await this.give(
        changedTrajectory(object.trajectory.data!, object.state, made.model, async (ctx, state) => {
          const same = matchAtoms(model, state);
          const flags = same && Uint8Array.from(same, (atom) => (atom < 0 ? 0 : wanted[atom]!));
          return (flags && (await hydrogenate(ctx, state, flags)))?.model ?? state;
        }),
      );
      this.sources.add(trajectory.ref);
      await this.redraw(
        object,
        {},
        { source: { ...object, data: trajectory.ref, trajectory }, ...made },
      );
      const next = this.get(object.name);
      const isNew = Uint8Array.from(made.matches, (match) => (match < 0 ? 1 : 0));
      const hydrogens = atomsFlagged(next.structure, isNew);
      await this.paint({ kind: 'element', keepCarbons: true }, [
        { object: next, atoms: hydrogens },
      ]);
      await next.view.refreshColors();
      await this.follow([next]);
    }
    if (added === 0) {
      throw new EngineError('no-hydrogens', 'Those atoms have all their hydrogens already.');
    }
    await this.sweep();
    await this.settle();
    return added;
  }

  async addSymmetryMates(
    prefix: string,
    name: string,
    selection: string,
    distance: number,
  ): Promise<readonly string[]> {
    const object = this.get(name);
    const model = object.structure.models[0]!;
    if (!hasUnitCell(object.structure)) {
      throw new EngineError(
        'no-unit-cell',
        `“${object.name}” isn’t a crystal, so it has no copies.`,
      );
    }
    const around = this.matchOne(selection, 'look around').atoms;
    const place = placeInScene(object);
    const mates = await matesNear(model, around, distance, place);
    if (mates.length === 0) {
      throw new EngineError(
        'nothing-selected',
        `No other copy in the crystal comes within ${distance} Å.`,
      );
    }
    if (
      mates.length > MOST_MATES ||
      mates.length * model.atomicHierarchy.atoms._rowCount > MOST_ATOMS_AT_ONCE
    ) {
      throw new EngineError(
        'too-many-states',
        `That is too much to draw at once: ${mates.length} copies. Use a shorter distance.`,
      );
    }
    for (const mate of mates) this.checkFree(prefix + mate.name);
    const { drawing, assigned, kept } = object;
    const made: string[] = [];
    for (const mate of mates) {
      const trajectory = await this.give(copyTrajectory(object.trajectory.data!, object.state));
      const called = prefix + mate.name;
      const source = {
        ...object,
        name: called,
        data: trajectory.ref,
        trajectory,
        states: 1,
        poses: undefined,
      };
      const matrix = place ? Mat4.mul(Mat4(), place, mate.matrix) : mate.matrix;
      const sameCopies = object.assembly === null;
      const drawn = await this.draw(source, {
        state: 1,
        assembly: null,
        drawing,
        assigned,
        matrix,
        kept: kept && { flags: kept, from: model, sameCopies },
      });
      const shown = await this.dress(
        source,
        object,
        drawn,
        matchAtoms(model, drawn.structure.models[0]!)!,
      );
      const { title, experiment, origin, states, data } = source;
      this.add(
        {
          name: called,
          title,
          experiment,
          origin,
          states,
          data,
          trajectory,
          ...drawn,
          drawing,
          group: null,
        },
        shown,
      );
      made.push(called);
    }
    await this.settle();
    return made;
  }

  // ── Superposition ────────────────────────────────────────────────────────

  async superpose(
    mobile: string,
    target: string,
    { by, cutoff = 2, cycles = 5 }: { by: AlignMethod; cutoff?: number; cycles?: number },
  ): Promise<Superposition> {
    const [moving, still] = [mobile, target].map((one) => this.matchOne(one, 'align')) as [
      Match,
      Match,
    ];
    checkApart(moving, still);
    const { matrix, result, matched } =
      by === 'sequence'
        ? fitBySequence(moving.atoms, still.atoms, { cutoff, cycles })
        : fitByStructure(moving.atoms, still.atoms);
    const about = { by, mobile: moving.object.id, target: still.object.id, result };
    this.comparing = compared(about, matched);
    await this.moveBy(moving.object, matrix);
    return result;
  }

  private moveBy(object: LoadedObject, matrix: Mat4): Promise<void> {
    const before = object.matrix;
    return this.redraw(object, { matrix: before ? Mat4.mul(Mat4(), matrix, before) : matrix });
  }

  comparison(): ComparisonSummary | null {
    const { comparing } = this;
    if (!comparing) return null;
    const subjects = this.comparedObjects(comparing);
    const of = [comparing, ...subjects.flatMap(({ name, structure }) => [name, structure])];
    const said = this.comparisonSaid;
    if (said && said.of.length === of.length && said.of.every((one, i) => one === of[i])) {
      return said.summary;
    }
    const summary = summaryOfComparison(comparing, subjects);
    this.comparisonSaid = { of, summary };
    return summary;
  }

  private comparedObjects({ mobile, target }: Comparison): LoadedObject[] {
    return [...this.loaded.values()].filter(({ id }) => id === mobile || id === target);
  }

  async fitAtoms(
    pairs: readonly (readonly [mobile: string, target: string])[],
  ): Promise<Superposition> {
    const found = pairs.map(([mobile, target]) => {
      const pair = [this.matchOne(mobile, 'move'), this.matchOne(target, 'fit onto')] as const;
      checkApart(...pair);
      return pair;
    });
    const { object } = found[0]![0];
    const other = found.find(([moving]) => moving.object !== object);
    if (other) {
      throw new EngineError(
        'several-objects',
        `Both “${object.name}” and “${other[0].object.name}” would move. Fit one at a time.`,
      );
    }
    const { matrix, result } = fitInOrder(
      found.map(([moving, still]) => [moving.atoms, still.atoms]),
    );
    await this.moveBy(object, matrix);
    return result;
  }

  // ── Ensembles ────────────────────────────────────────────────────────────

  /** The states of an object, which has to have several. */
  private framesOf({ name, states, trajectory }: LoadedObject): Promise<Model[]> {
    if (states === 1) {
      throw new EngineError('unknown-state', `“${name}” has only one state.`);
    }
    return this.plugin.runTask(
      Task.create('Read the states', (ctx) => framesOf(ctx, trajectory.data!)),
    );
  }

  async fitStates(selection: string, reference: number): Promise<EnsembleFit> {
    const { object, atoms } = this.matchOne(selection, 'fit the states of');
    const frames = await this.framesOf(object);
    checkState(object, reference);
    // The copies of an assembly all have the atoms of one model.
    const wanted = new Set<number>();
    Atoms.forEachLocation(atoms, ({ element }) => void wanted.add(element));
    const model = object.structure.models[0]!;
    const { poses, fit } = fitFrames(frames, model, [...wanted], reference);
    await this.redraw(object, { poses });
    return fit;
  }

  async fluctuations(selection: string): Promise<readonly ResidueFluctuation[]> {
    const [place, ...more] = this.namedPlaces(selection);
    if (more.length > 0) this.matchOne(selection, 'follow the states of');
    const object = this.get(place!.name);
    const frames = await this.framesOf(object);
    const residues = residuesIn([place!]).flatMap((residue) => {
      const trace = traceOf(residue);
      return trace === undefined ? [] : [{ ref: residue.ref, trace }];
    });
    const found = fluctuationsIn(
      frames,
      object.poses,
      place!.atoms.structure.models[0]!,
      residues.map(({ trace }) => trace),
    );
    return residues.flatMap(({ ref }, i) =>
      Number.isNaN(found[i]!) ? [] : [{ ...ref, rmsf: found[i]! }],
    );
  }

  compare(mobile: string, target: string, fit: boolean): Superposition {
    const [one, other] = [mobile, target].map((text) => this.matchOne(text, 'compare').atoms);
    return compareAtoms(one!, other!, fit);
  }

  // ── Measurements ─────────────────────────────────────────────────────────

  async measure(
    kind: MeasurementKind,
    name: string,
    selections: readonly string[],
    { mode = 'atoms', cutoff }: { mode?: MeasureMode; cutoff?: number | undefined } = {},
  ): Promise<MeasurementSummary> {
    const places = selections.map((selection) => this.placesOf(selection));
    let groups: measuring.Corner[][];
    if (mode === 'centers' || mode === 'mass') groups = [places.map(measuring.middleOf)];
    else if (kind !== 'distance') {
      groups = [places.map((place, i) => measuring.onlyAtom(place, selections[i]!))];
    } else if (mode === 'atoms') {
      groups = measuring.pairsBetween(places[0]!, places[1]!, cutoff);
    } else {
      const models = new Set(places.flat().map(({ atoms }) => atoms.structure.models[0]!));
      for (const model of models) {
        await this.plugin.runTask(
          Task.create('Find donors and acceptors', (ctx) => polarAtoms(ctx, model)),
        );
      }
      groups = measuring.polarPairs(places[0]!, places[1]!, cutoff);
    }
    if (new Set(groups[0]!.map((corner) => JSON.stringify(corner))).size < groups[0]!.length) {
      throw new EngineError(
        'cannot-measure',
        kind === 'distance'
          ? 'Both selections are the same atoms, with the same middle.'
          : 'An angle needs a different atom at each corner.',
      );
    }
    if (!this.measurementCalled(name)) this.checkFree(name);
    const made: measuring.Measurement = {
      name,
      kind,
      groups,
      byMass: mode === 'mass',
      enabled: true,
      dashes: this.dashOptions,
      offset: null,
    };
    this.measured = [...this.measured.filter((one) => !isCalled(one, name)), made];
    await this.settle();
    return this.measurements().find((one) => one.name === name)!;
  }

  measurements(): readonly MeasurementSummary[] {
    if (this.measured.length === 0) return [];
    const points = this.pointsOf();
    return this.measured.map((one) => measuring.summaryOf(one, points(one)));
  }

  measuredValues(): readonly MeasuredValue[] {
    const objects = new Map(Array.from(this.loaded.values(), (object) => [object.id, object]));
    const locate = this.locator();
    return this.measured.flatMap(({ name, kind, groups, byMass }) =>
      groups.flatMap((group) => {
        const at = group.map((corner) => measuring.positionOf(corner, locate, byMass));
        if (!at.every((point) => point !== null)) return [];
        const points = group.map((corner) => measuring.describeCorner(corner, locate, objects));
        return [{ name, kind, points, value: measuring.valueOf(kind, at) }];
      }),
    );
  }

  async mark(selections: readonly string[] | null): Promise<void> {
    this.marked = selections && selections.map((one) => measuring.middleOf(this.placesOf(one)));
    await this.drawMeasurements();
  }

  private placesOf(selection: string): measuring.Place[] {
    return this.matchSome(selection).map(({ object, atoms }) => ({ object: object.id, atoms }));
  }

  private locator() {
    const objects = [...this.loaded.values()];
    return measuring.locateIn(new Map(objects.map(({ id, structure }) => [id, structure])));
  }

  /** The positions of a measurement's corners, leaving out what isn't there at the moment. */
  private pointsOf(): (one: Pick<measuring.Measurement, 'groups' | 'byMass'>) => MolVec3[][] {
    const locate = this.locator();
    return ({ groups, byMass }) =>
      groups.flatMap((group) => {
        const points = group.map((corner) => measuring.positionOf(corner, locate, byMass));
        return points.every((point) => point !== null) ? [points] : [];
      });
  }

  async setDashes(change: Partial<DashOptions>, name?: string): Promise<void> {
    if (name !== undefined && name !== 'all') {
      if (!this.measurementCalled(name)) throw noMeasurement(name);
    } else this.dashOptions = { ...this.dashOptions, ...change };
    this.measured = this.measured.map((one) =>
      name === undefined || name === 'all' || isCalled(one, name)
        ? { ...one, dashes: { ...one.dashes, ...change } }
        : one,
    );
    await this.settle();
  }

  dashes(name?: string): DashOptions {
    if (name === undefined) return this.dashOptions;
    const found = this.measurementCalled(name);
    if (!found) throw noMeasurement(name);
    return found.dashes;
  }

  private measurementCalled(name: string): measuring.Measurement | undefined {
    return this.measured.find((one) => isCalled(one, name));
  }

  /** Draw the measurements that look different now, and take away those that are gone. */
  private drawMeasurements(light = this.isLight()): Promise<void> {
    // Clicking and dragging draw them too, while a command is running.
    const next = this.measuring.then(() => this.redrawMeasurements(light));
    this.measuring = next.catch(() => {});
    return next;
  }

  private async redrawMeasurements(light: boolean): Promise<void> {
    const wanted = new Map<string, () => { drawing: measuring.Drawing; props: object }>();
    const points = this.pointsOf();
    const { onLight } = this.options.palette;
    const { text, ...look } = labelLook(this.usual, light);
    const propsFor = ({ color, length, radius }: DashOptions) => ({
      color: Color(light ? onLight(color) : color),
      dashLength: length,
      dashRadius: radius,
      textColor: Color(text),
      textScale: this.usual.labelScale,
      ...look,
    });
    // Their ends stay behind, and their values with them, while an object is on its way.
    const left = (
      corners: readonly (readonly { readonly object: number; readonly atom: number }[])[],
    ) =>
      corners
        .flat()
        .some(({ object, atom }) => this.isOnTheWay(object) || !this.presenceOf(object, atom));
    for (const one of this.measured) {
      if (!one.enabled || left(one.groups.flat())) continue;
      const places = points(one);
      const props = propsFor(one.dashes);
      const { name, kind, offset, dashes } = one;
      const key = JSON.stringify([name, kind, places, offset, dashes.labels, props]);
      wanted.set(key, () => ({ drawing: measuring.draw(one, places), props }));
    }
    const locate = this.locator();
    const { interactions: colors } = this.options.palette;
    for (const set of this.contacts.all()) {
      if (!set.enabled) continue;
      const still = { ...set, found: set.found.filter(({ ends }) => !left(ends)) };
      for (const [kind, paths] of pathsOf(still, locate)) {
        const props = propsFor({ ...INTERACTION_DASHES, color: colors[kind], labels: false });
        const drawing = { paths, dots: [], labels: [] };
        wanted.set(JSON.stringify([set.name, kind, paths, props]), () => ({ drawing, props }));
      }
    }
    if (this.marked && this.marked.length > 0) {
      const dots = points({ groups: this.marked.map((corner) => [corner]), byMass: false }).flat();
      const props = propsFor(this.dashOptions);
      const drawing = { paths: [dots], dots, labels: [] };
      wanted.set(JSON.stringify(['', dots, props]), () => ({ drawing, props }));
    }
    for (const [key, { ref }] of [...this.shapes]) {
      if (wanted.has(key)) continue;
      this.shapes.delete(key);
      await this.discard(ref);
    }
    for (const [key, make] of wanted) {
      if (this.shapes.has(key)) continue;
      const shape = this.plugin
        .build()
        .toRoot()
        .apply(MeasurementShape, make() as never);
      await shape.commit();
      this.shapes.set(key, { ref: shape.ref });
    }
  }

  private async settle(): Promise<void> {
    await this.drawSpotlight();
    await this.drawMeasurements();
    await this.maps.draw(this.isLight());
    await this.changed();
  }

  // ── Density maps ─────────────────────────────────────────────────────────

  densitySite(selection: string): DensitySite {
    const { object, atoms } = this.matchOne(selection, 'show density around');
    const { pdb } = this.origin(object.name);
    if (!pdb) {
      throw new EngineError(
        'no-density',
        `“${object.name}” isn’t an entry of the PDB, so there is no map for it.`,
      );
    }
    const { low, high } = inFileFrame(positionsOf([atoms]), placeInScene(object));
    return {
      object: object.name,
      entry: pdb,
      box: { low: triple(low), high: triple(high) },
      whole: atoms.structure.elementCount === Atoms.size(atoms),
    };
  }

  async showDensity(request: DensityRequest): Promise<readonly DensitySummary[]> {
    const { name, selection, data, usualLevel, level, entry, radius, style } = request;
    for (const one of densityNames(name)) if (!this.maps.called(one)) this.checkFree(one);
    const { object, atoms } = this.matchOne(selection, 'show density around');
    // Maps hardly show hydrogens.
    const { atoms: positions } = inFileFrame(positionsOf([atoms], false), placeInScene(object));
    const about = { object: object.id, entry, atoms: positions, radius, style };
    const names = await this.maps.add(name, data, about, { level, usual: usualLevel });
    await this.changed();
    return this.densities().filter((one) => names.includes(one.name));
  }

  async changeDensity(change: DensityChange, name?: string): Promise<void> {
    if (name !== undefined && !this.maps.called(name)) throw noDensity(name);
    if (this.maps.names().length === 0) {
      throw new EngineError('unknown-object', 'There is no density map yet. Use density first.');
    }
    await this.maps.change(change, name);
    await this.changed();
  }

  densities(): readonly DensitySummary[] {
    return this.maps.summaries(this.isLight());
  }

  densityAt(name: string): readonly number[] {
    if (!this.maps.called(name)) throw noDensity(name);
    return this.maps.heights(name);
  }

  // ── Interactions ─────────────────────────────────────────────────────────

  async findInteractions(
    name: string,
    selection: string,
    others: string | null,
    kinds: readonly ContactKind[] = CONTACT_KINDS,
  ): Promise<InteractionSummary> {
    if (!this.contacts.called(name)) this.checkFree(name);
    const from = this.placesOf(selection);
    const to =
      others === null
        ? from.map(({ object, atoms }) => ({ object, atoms: Atoms.all(atoms.structure) }))
        : this.placesOf(others);
    await this.contacts.find(name, [from, to], kinds);
    await this.settle();
    return this.interactions().find((one) => isCalled(one, name))!;
  }

  async findBackboneBonds(name: string, selection: string): Promise<InteractionSummary> {
    if (!this.contacts.called(name)) this.checkFree(name);
    await this.contacts.find(name, [this.placesOf(selection)], BACKBONE_KINDS);
    await this.settle();
    return this.interactions().find((one) => isCalled(one, name))!;
  }

  interactions(): readonly InteractionSummary[] {
    return this.interactionsOn(this.isLight());
  }

  private interactionsOn(light: boolean): InteractionSummary[] {
    const { interactions, onLight } = this.options.palette;
    const colorOf = (kind: InteractionKind) =>
      light ? onLight(interactions[kind]) : interactions[kind];
    return this.contacts.all().map((set) => summaryOfSet(set, colorOf));
  }

  interactionList(name?: string): readonly Interaction[] {
    if (name === undefined) return this.contacts.list();
    const set = this.contacts.called(name);
    if (!set) throw noInteractions(name);
    return this.contacts.list([set]);
  }

  async showInteractions(
    kinds: readonly InteractionKind[],
    shown: boolean,
    name?: string,
  ): Promise<void> {
    if (name !== undefined && !this.contacts.called(name)) throw noInteractions(name);
    if (this.contacts.all().length === 0) {
      throw new EngineError('unknown-object', 'There are no interactions yet.');
    }
    this.contacts.change(name, ({ hidden }) => {
      const next = new Set(hidden);
      for (const kind of kinds) {
        if (shown) next.delete(kind);
        else next.add(kind);
      }
      return { hidden: next };
    });
    await this.settle();
  }

  async focus(target: FocusTarget | null): Promise<FocusSummary | null> {
    if (target) {
      let name = FOCUS;
      const isTaken = (one: string) => {
        try {
          this.checkFree(one);
          return false;
        } catch {
          return true;
        }
      };
      for (let i = 2; !this.focused() && isTaken(name); i++) name = `${FOCUS}_${i}`;
      await this.contacts.focus(target, (one) => this.namedPlaces(one), name, CONTACT_KINDS);
      const { selections, kind } = this.focused()!;
      await this.settle();
      const atoms = [...this.contacts.spotlight()!.values()];
      const wanted =
        kind === 'ligand' ? this.matchSome(selections[0]!).map(({ atoms: own }) => own) : atoms;
      const { center } = boundingSphere(wanted);
      // What is around may be on one side only.
      const around = boundingSphere(atoms);
      const radius = around.radius + MolVec3.distance(center, around.center);
      // From where it looks widest. A single atom looks the same from everywhere.
      const side =
        wanted.reduce((sum, one) => sum + Atoms.size(one), 0) > 3
          ? principalView(positionsOf(wanted), this.rig.pose())
          : undefined;
      this.rig.zoom({ center, radius: radius + 1 }, VIEW_CHANGE_MS, side);
      return this.focused();
    }
    if (this.contacts.endFocus()) await this.settle();
    return null;
  }

  focused(): FocusSummary | null {
    return this.contacts.focusSummary();
  }

  diagram(): LigandDiagram | null {
    return this.contacts.diagram();
  }

  /** Dim what isn't in focus, in every state that is drawn. */
  private async drawSpotlight(): Promise<void> {
    const bright = this.contacts.spotlight();
    for (const object of this.loaded.values()) {
      const views = viewsOf(object);
      if (!bright) {
        for (const view of views) await view.setSpotlight(null);
        continue;
      }
      const atoms = everywhere(object, bright.get(object.id) ?? Atoms.none(object.structure));
      for (const [i, view] of views.entries()) {
        await view.setSpotlight({ bright: atoms[i]!, sticks: atoms[i]! });
      }
    }
  }

  /** Which residues would be lamps. Only what can be seen shines. */
  private lampsFor(selection: string): { object: LoadedObject; lamps: Lamp[] }[] {
    if (!selection) return [];
    const objects = [...this.loaded.values()].filter(({ enabled }) => enabled);
    const main = selection === 'on' || selection === 'auto';
    const wanted = main
      ? objects.map((object) => ({ object, atoms: object.classes.ligand }))
      : this.match(selection).filter(({ object }) => object.enabled);
    const found = wanted.flatMap(({ object, atoms }) => {
      const seen = object.view.visible();
      if (seen.length === 0) return [];
      const shown = seen.reduce((all, one) => Atoms.union(all, one));
      return lampsIn(Atoms.intersect(atoms, shown)).map((lamp) => ({ object, lamp }));
    });
    found.sort((a, b) => b.lamp.size - a.lamp.size);
    // Salts and what is left of the solvent would light places where nothing happens.
    const least = Math.max(
      main ? (found[0]?.lamp.size ?? 0) / 2 : 0,
      selection === 'auto' ? SMALLEST_LAMP : 0,
    );
    const lit = found.slice(0, MOST_LAMPS).filter(({ lamp }) => lamp.size >= least);
    return objects.map((object) => ({
      object,
      lamps: lit.filter((one) => one.object === object).map(({ lamp }) => lamp),
    }));
  }

  lamps(selection = this.viewOptions.lamp): LampSummary {
    const count = this.lampsFor(selection).reduce((sum, { lamps }) => sum + lamps.length, 0);
    return { count, most: MOST_LAMPS, light: this.stage.hasLamps };
  }

  private async drawLamps(): Promise<void> {
    const { lamp, lampColor, lampBrightness } = this.viewOptions;
    if (!lamp && !this.lit) return;
    this.lit = lamp !== '';
    let wanted: ReturnType<MolstarEngine['lampsFor']> = [];
    try {
      wanted = this.lampsFor(lamp);
    } catch (cause) {
      // It can name a selection or an object that is gone.
      if (!(cause instanceof EngineError)) throw cause;
    }
    const places = wanted.flatMap(({ lamps }) => lamps.map(({ place }) => place));
    const color = Color.toRgbNormalized(Color(lampColor)) as unknown as [number, number, number];
    const owners = wanted.flatMap(({ object, lamps }) =>
      lamps.map(({ unit, indices }) => ({
        id: object.id,
        atoms: indices.map((i) => unit.elements[i]!),
      })),
    );
    this.lampsNow =
      places.length > 0
        ? { places, color, strength: lampBrightness, gentle: lamp === 'auto', owners }
        : null;
    if (this.lampsNow) this.placeLamps();
    else this.stage.setLamps(null);
    for (const object of this.loaded.values()) {
      const own = wanted.find((one) => one.object === object)?.lamps ?? [];
      const atoms = own.length > 0 ? atomsOfLamps(object.classes.ligand, own) : null;
      await object.view.setLamp(atoms);
    }
  }

  field(): FieldSummary {
    return { lines: this.fieldNow?.lines?.lines ?? 0, drawn: this.stage.hasFlow };
  }

  /** Follow the electric field around everything that is turned on. */
  private async drawField(): Promise<void> {
    const { field } = this.viewOptions;
    if (!this.stage.hasFlow || (!field && !this.fieldNow)) return;
    const structures = [...this.loaded.values()]
      .filter(({ enabled }) => enabled)
      .map(({ structure }) => structure);
    const near = this.nearTo(field);
    if (!field || structures.length === 0 || near?.length === 0) {
      this.fieldNow = null;
      return this.placeField();
    }
    const before = this.fieldNow;
    if (!before || !isSameField(before, { structures, near })) {
      const found = compute('field', {
        ...joinCharges(structures.map((structure) => describeCharges(structure).job)),
        near: near && Float32Array.from(positionsOf(near)),
      });
      this.fieldNow = { structures, near, found, lines: null };
    }
    const now = this.fieldNow!;
    now.lines = await now.found;
    // Something else may be wanted by now.
    if (this.fieldNow === now) this.placeField();
  }

  /** Null for everything, and empty for what can't be found. */
  private nearTo(selection: string): readonly Atoms[] | null {
    if (!selection || selection === 'on') return null;
    try {
      return this.matchSome(selection).map(({ atoms }) => atoms);
    } catch (cause) {
      // It can name something that is gone.
      if (!(cause instanceof EngineError)) throw cause;
      return [];
    }
  }

  /** Whether anything is between two of its shapes, so that what was found for one is wrong. */
  private isAnyOnTheWay(): boolean {
    return [...this.loaded.values()].some(({ id, enabled, state }) => {
      const place = enabled ? this.glides.placeOf(id) : null;
      return place !== null && place !== state - 1;
    });
  }

  /** The lines belong to one shape, so they go while anything is on its way to another. */
  private placeField(light = this.isLight()): void {
    const lines = this.fieldNow?.lines;
    const away = this.isAnyOnTheWay();
    const colors = this.fieldColors(light);
    const shown = lines && !away ? colors.join() : '';
    if (lines === this.fieldPlaced && shown === this.fieldShown) return;
    this.fieldPlaced = lines ?? null;
    this.fieldShown = shown;
    if (lines && shown) {
      const share = (i: number) =>
        Color.toRgbNormalized(Color(colors[i]!)) as unknown as [number, number, number];
      this.stage.setFlow({ ...lines, colors: [share(0), share(1), share(2)] });
    } else this.stage.setFlow(null);
    this.events.emit('view', this.view());
  }
  private fieldPlaced: FieldLines | null = null;

  private fieldColors(light: boolean): readonly Rgb[] {
    const { ramps, onLight } = this.options.palette;
    return ramps.electrostatic.map((color) => (light ? onLight(color) : color));
  }

  private fieldLegend(light = this.isLight()): Legend | null {
    return this.fieldShown ? fieldLegend(this.fieldColors(light)) : null;
  }

  hollows(): HollowsSummary {
    const { volumes = [] } = this.hollowsNow?.hollows ?? {};
    return { volumes: [...volumes], drawn: this.stage.hasMist };
  }

  /** Fill the channels and pockets of everything that is turned on. */
  private async drawHollows(): Promise<void> {
    const { hollows, hollowWidth: width } = this.viewOptions;
    if (!this.stage.hasMist || (!hollows && !this.hollowsNow)) return;
    const objects = [...this.loaded.values()].filter(({ enabled }) => enabled);
    const structures = objects.map(({ structure }) => structure);
    const near = this.nearTo(hollows);
    if (!hollows || structures.length === 0 || near?.length === 0) {
      this.hollowsNow = null;
      return this.placeHollows();
    }
    const before = this.hollowsNow;
    if (!before || before.width !== width || !isSameField(before, { structures, near })) {
      const found = compute('hollows', {
        ...wallsOf(objects.map(({ classes }) => classes.polymer)),
        near: near && Float32Array.from(positionsOf(near)),
        width,
      });
      this.hollowsNow = { structures, near, width, found, hollows: null };
    }
    const now = this.hollowsNow!;
    now.hollows = await now.found;
    // Something else may be wanted by now.
    if (this.hollowsNow === now) this.placeHollows();
  }

  private placeHollows(light = this.isLight()): void {
    const hollows = this.hollowsNow?.hollows ?? null;
    const colors = this.hollowColors(light);
    const shown = hollows && !this.isAnyOnTheWay() ? colors.join() : '';
    if (hollows === this.hollowsPlaced && shown === this.hollowsShown) return;
    this.hollowsPlaced = hollows;
    this.hollowsShown = shown;
    const share = (i: number) =>
      Color.toRgbNormalized(Color(colors[i]!)) as unknown as [number, number, number];
    // Large hollows would hide what is in them, and ink on white is fainter than light on black.
    const thickness =
      (light ? 2.5 : 1) * Math.max(0.06, Math.min(0.25, 5 / (hollows?.sphere[3] ?? 1)));
    this.setMists({
      hollows:
        hollows && shown
          ? [
              {
                ...{ cells: hollows.cells, size: hollows.size, toScene: hollows.toSpace },
                ...{ sphere: hollows.sphere, level: 0.3, thickness },
                ...{ color: share(0), others: [share(1), share(2)] },
              },
            ]
          : [],
    });
    this.events.emit('view', this.view());
  }
  private hollowsPlaced: Hollows | null = null;

  private hollowColors(light: boolean): readonly Rgb[] {
    const { ramps, onLight } = this.options.palette;
    return ramps.hollows.map((color) => (light ? onLight(color) : color));
  }

  private hollowsLegend(light = this.isLight()): Legend | null {
    return this.hollowsShown ? hollowsLegend(this.hollowColors(light)) : null;
  }

  private setMists(change: Partial<typeof this.mists>): void {
    this.mists = { ...this.mists, ...change };
    this.stage.setMists([...this.mists.maps, ...this.mists.hollows]);
  }

  private focusLens(): void {
    const { lens, lensBlur: blur } = this.viewOptions;
    this.lensNow = null;
    if (!lens) return this.stage.setLens(null);
    let focus: LensWanted['focus'] = null;
    let owners: Owner[] = [];
    try {
      if (lens !== 'on' && lens !== 'auto') {
        focus = triple(boundingSphere(this.toShow(lens)).center);
        owners = this.matchSome(lens).map(({ object, atoms }) => ({
          id: object.id,
          atoms: numbersOf(atoms),
        }));
      }
    } catch (cause) {
      // It can name something that is gone. The middle of the view is a good guess then.
      if (!(cause instanceof EngineError)) throw cause;
    }
    this.lensNow = { focus, blur, gentle: lens === 'auto', owners };
    this.placeLens();
  }

  /** Lamps go along with what they are in. */
  private placeLamps(): void {
    if (!this.lampsNow) return;
    const { places, owners, ...light } = this.lampsNow;
    const now = places.map((place, i): Vec3 => {
      const drift = this.driftOf(owners[i]!.id, owners[i]!.atoms);
      return [place[0] + drift[0], place[1] + drift[1], place[2] + drift[2]];
    });
    const shares = owners.map(({ id, atoms }) => this.presenceOf(id, atoms[0]!));
    this.stage.setLamps({ ...light, places: now, shares });
  }

  private placeLens(): void {
    if (!this.lensNow) return;
    const { focus, blur, gentle, owners } = this.lensNow;
    if (!focus) return this.stage.setLens({ focus, blur, gentle });
    const all = owners.reduce((sum, { atoms }) => sum + atoms.length, 0);
    let [x, y, z] = focus;
    for (const { id, atoms } of owners) {
      const [dx, dy, dz] = this.driftOf(id, atoms);
      const share = atoms.length / all;
      [x, y, z] = [x + dx * share, y + dy * share, z + dz * share];
    }
    this.stage.setLens({ focus: [x, y, z], blur, gentle });
  }

  // ── What there is to know about residues ─────────────────────────────────

  private namedPlaces(selection: string): NamedPlace[] {
    return this.matchSome(selection).map(({ object, atoms }) => ({
      object: object.id,
      name: object.name,
      atoms,
    }));
  }

  /** The same objects in whole. */
  private wholeOf(places: readonly NamedPlace[]): NamedPlace[] {
    return places.map((place) => ({ ...place, atoms: Atoms.all(place.atoms.structure) }));
  }

  torsions(selection: string): readonly Torsions[] {
    return this.namedPlaces(selection).flatMap((place) =>
      torsionsOf(peptidesIn([place]))
        .map(({ peptide, phi, psi, class: kind }) => ({
          ...refOf(
            place.name,
            place.atoms.structure,
            peptide.unit,
            peptide.ca!.atom as ElementIndex,
          ),
          phi,
          psi,
          class: kind,
        }))
        .sort(inOrder),
    );
  }

  residues(selection: string): readonly ResidueSummary[] {
    const places = this.namedPlaces(selection);
    const bridged = new Set(
      disulfidesIn(residuesIn(this.wholeOf(places))).flatMap(({ keys }) => keys),
    );
    return residuesIn(places).map(({ key, ref, structure, unit, atoms }) => {
      const location = locationOf(structure, unit, atoms[0]!);
      const molecule = moleculeType(location);
      const polymer = molecule === 'protein' || molecule === 'dna' || molecule === 'rna';
      const name = unit.model.atomicHierarchy.atoms.label_comp_id.value(atoms[0]!);
      const { B_iso_or_equiv: factors } = unit.model.atomicConformation;
      return {
        ...ref,
        molecule,
        code: polymer ? letterOf(parentOf(name) ?? name) : '',
        b: atoms.reduce((sum, atom) => sum + factors.value(atom), 0) / atoms.length,
        atoms: atoms.length,
        bridged: bridged.has(key),
      };
    });
  }

  async areas(selection: string): Promise<readonly ResidueArea[]> {
    const found: ResidueArea[] = [];
    for (const { object, atoms } of this.matchSome(selection)) {
      const byUnit = await this.reachedIn(object);
      for (const residue of residuesIn([{ object: object.id, name: object.name, atoms }])) {
        const own = byUnit.get(residue.unit.id);
        const areas = residue.atoms.flatMap((atom) => own?.get(atom) ?? []);
        if (areas.length === 0) continue;
        const area = areas.reduce((sum, one) => sum + one, 0);
        found.push({ ...residue.ref, area, relative: relativeArea(residue, area) });
      }
    }
    if (found.length > 0) return found;
    throw new EngineError('cannot-analyse', 'That is only water, which has no surface here.');
  }

  /** Worked out once for all of an object, but for its waters. */
  private reachedIn({ structure, classes, id, name }: LoadedObject) {
    let known = this.reached.get(structure);
    if (known) return known;
    const work = async () => {
      const atoms = Atoms.subtract(Atoms.all(structure), classes.water);
      const residues = residuesIn([{ object: id, name, atoms }]);
      const { job, owners, atoms: listed } = describeBalls(residues);
      const areas = await compute('area', job);
      const byUnit = new Map<number, Map<number, number>>();
      areas.forEach((area, i) => {
        const { unit } = residues[owners[i]!]!;
        let own = byUnit.get(unit.id);
        if (!own) byUnit.set(unit.id, (own = new Map()));
        own.set(listed[i]!, area);
      });
      return byUnit;
    };
    known = work();
    this.reached.set(structure, known);
    known.catch(() => this.reached.delete(structure));
    return known;
  }

  // ── What a student can read about it (Epic 13) ───────────────────────────

  entry(name: string): EntryFacts {
    const object = this.get(name);
    const details = entryOf(object.structure.models[0]!);
    const { pdb, citation } = this.origin(name);
    const missingChains = this.sequences(name).flatMap((chain) => {
      const residues = chain.residues.filter(({ kind }) => kind === 'missing').length;
      return residues === 0 ? [] : [{ chain: chain.id, residues }];
    });
    const { summary } = object;
    return {
      object: object.name,
      title: summary.title,
      pdb,
      keywords: details.keywords,
      experiment: summary.experiment,
      rWork: details.rWork,
      rFree: details.rFree,
      deposited: details.deposited,
      released: details.released,
      citation,
      entities: details.entities,
      organisms: details.organisms,
      alignments: details.alignments,
      missing: missingChains.reduce((sum, { residues }) => sum + residues, 0),
      missingChains,
      predicted: summary.predicted,
      confidence: summary.predicted ? confidenceOf(object.structure) : null,
      states: object.states,
      assemblies: summary.assemblies,
      alternateResidues: summary.alternateResidues,
      hydrogens: summary.hydrogens,
    };
  }

  async residueFacts(selection: string): Promise<ResidueFacts> {
    const [residue] = residuesIn(this.namedPlaces(selection));
    if (!residue) throw new EngineError('cannot-analyse', 'There is no residue there.');
    const { structure, unit, atoms, ref } = residue;
    const object = this.get(ref.object);
    const location = locationOf(structure, unit, atoms[0]!);
    const name = Props.atom.label_comp_id(location);
    const molecule = moleculeType(location);
    const polymer = molecule === 'protein' || molecule === 'dna' || molecule === 'rna';
    const parent = parentOf(name);
    const { B_iso_or_equiv: factors } = unit.model.atomicConformation;
    const { label_alt_id } = unit.model.atomicHierarchy.atoms;
    const alternates = [
      ...new Set(atoms.map((atom) => label_alt_id.value(atom)).filter(Boolean)),
    ].sort();
    const [torsions] = this.torsions(selection);
    const bridge = this.disulfides(selection).find(({ from }) => from.atom === ref.atom);
    const sites = sitesOf(unit.model).get(siteKey(ref.chain, ref.residueNumber)) ?? [];
    return {
      ...ref,
      molecule,
      code: polymer ? letterOf(parent ?? name) : '',
      component: await this.componentFacts(object, name, residue),
      parent: parent ?? '',
      secondary: secondaryStructure(location),
      phi: torsions?.phi ?? null,
      psi: torsions?.psi ?? null,
      b: atoms.reduce((sum, atom) => sum + factors.value(atom), 0) / atoms.length,
      occupancy: occupancyOf(structure, unit, atoms),
      atoms: atoms.length,
      alternates,
      bridge: bridge ? bridge.to : null,
      sites,
      links: linksOf(residue, ref.object),
      selection: selectionOfResidue(ref),
    };
  }

  async components(selection: string): Promise<readonly ComponentFacts[]> {
    const found: ComponentFacts[] = [];
    for (const { object, atoms } of this.matchSome(selection)) {
      const chosen = Atoms.intersect(atoms, Atoms.union(object.classes.ligand, object.classes.ion));
      if (Atoms.isEmpty(chosen)) continue;
      const residues = residuesIn([{ object: object.id, name: object.name, atoms: chosen }]);
      const byComponent = new Map<string, typeof residues>();
      for (const residue of residues) {
        const name = residue.unit.model.atomicHierarchy.atoms.label_comp_id.value(
          residue.atoms[0]!,
        );
        const own = byComponent.get(name);
        if (own) own.push(residue);
        else byComponent.set(name, [residue]);
      }
      for (const [name, all] of byComponent) {
        if (found.some((one) => one.id === name)) continue;
        found.push(await this.componentFacts(object, name, all[0]!, all.length));
      }
    }
    return found;
  }

  /** What the file's dictionary says about a component, and how it is drawn flat. */
  private async componentFacts(
    object: LoadedObject,
    name: string,
    residue: ResidueAtoms,
    copies = 1,
  ): Promise<ComponentFacts> {
    const { unit, atoms, structure } = residue;
    const chemical = chemicalOf(unit.model, name);
    const location = locationOf(structure, unit, atoms[0]!);
    const molecule = moleculeType(location);
    const kind =
      molecule === 'water'
        ? 'water'
        : molecule === 'ion'
          ? 'ion'
          : molecule === 'carbohydrate'
            ? 'carbohydrate'
            : molecule === 'ligand'
              ? 'ligand'
              : 'residue';
    const place: NamedPlace = {
      object: object.id,
      name: object.name,
      atoms: atomsOf(structure, unit, atoms),
    };
    let drawing: FlatDrawing | null;
    try {
      await this.plugin.runTask(
        Task.create('Find what can interact', (ctx) => prepareContacts(ctx, unit.model)),
      );
      const molecule = moleculeIn(place);
      drawing = molecule.atoms.length > 0 ? drawingOf(molecule) : null;
    } catch {
      // A drawing is a nicety; the facts are worth having without one.
      drawing = null;
    }
    return {
      id: name,
      name: chemical?.name ?? '',
      synonyms: chemical?.synonyms ?? '',
      formula: chemical?.formula ?? '',
      weight: chemical?.weight ?? 0,
      kind,
      inchiKey: chemical?.inchiKey ?? '',
      smiles: chemical?.smiles ?? '',
      copies,
      atoms: atoms.length,
      selection: `${object.name} and resn ${value(name)}`,
      drawing,
    };
  }

  rotamers(component: string): readonly Rotamer[] {
    return rotamersOf(component);
  }

  async mutate(
    selection: string,
    to: string,
    options: { readonly rotamer?: string } = {},
  ): Promise<Mutation> {
    const component = to.toUpperCase();
    const residues = residuesIn(this.namedPlaces(selection));
    const [residue] = residues;
    if (!residue || residues.length > 1) {
      throw new EngineError(
        'cannot-mutate',
        residue
          ? `That is ${residues.length} residues. Heme changes one at a time.`
          : 'There is no residue there.',
      );
    }
    if (!isAminoAcid(component)) {
      throw new EngineError(
        'cannot-mutate',
        `Heme can make a residue into one of the 20 amino acids, and “${to}” is not one of them.`,
      );
    }
    const object = this.get(residue.ref.object);
    const model = object.structure.models[0]!;
    if (object.path) {
      throw new EngineError(
        'cannot-mutate',
        'A movement can’t be mutated. Change its two ends, and make it again.',
      );
    }
    if (!canMutate(model)) {
      throw new EngineError(
        'cannot-mutate',
        'Heme can change residues only in structures from PDB and mmCIF files.',
      );
    }
    const location = locationOf(residue.structure, residue.unit, residue.atoms[0]!);
    if (moleculeType(location) !== 'protein') {
      throw new EngineError('cannot-mutate', 'Only a residue of a protein has a side chain.');
    }
    const all = rotamersOf(component);
    const rotamer = options.rotamer
      ? all.find((one) => one.name.toLowerCase() === options.rotamer!.toLowerCase())
      : all[0];
    if (options.rotamer !== undefined && !rotamer) {
      const names = all.map(({ name }) => name).join(', ');
      throw new EngineError(
        'cannot-mutate',
        all.length === 0
          ? `“${component}” has no side chain to turn, so it has no rotamers.`
          : `“${component}” has no rotamer called “${options.rotamer}”. It has ${names}.`,
      );
    }

    const { ref } = residue;
    const was = Props.atom.label_comp_id(location);
    const key = `${object.id}/${ref.chain}/${ref.residueNumber}`;
    const before = this.mutated.get(key);
    const from = before?.from ?? was;
    const lost = before?.interactions ?? (await this.sideInteractions(object, residue));
    const chis = rotamer?.chis ?? [];
    const made = await this.plugin.runTask(
      Task.create('Change the residue', (ctx) =>
        mutateResidue(ctx, model, residue.residue, component, chis),
      ),
    );
    if (!made) throw new EngineError('cannot-mutate', 'That residue has no backbone to build on.');
    const trajectory = await this.give(
      changedTrajectory(object.trajectory.data!, object.state, made.model, async (ctx, state) => {
        const same = matchAtoms(model, state);
        if (!same) return state;
        const where = same.findIndex((atom) => atom === residue.atoms[0]);
        if (where < 0) return state;
        const other = state.atomicHierarchy.residueAtomSegments.index[where]!;
        return (await mutateResidue(ctx, state, other, component, chis))?.model ?? state;
      }),
    );
    this.sources.add(trajectory.ref);
    await this.redraw(
      object,
      {},
      { source: { ...object, data: trajectory.ref, trajectory }, ...made },
    );
    const next = this.get(object.name);
    await this.paint({ kind: 'element', keepCarbons: true }, [
      {
        object: next,
        atoms: atomsFlagged(
          next.structure,
          Uint8Array.from(made.matches, (match) => (match < 0 ? 1 : 0)),
        ),
      },
    ]);
    await next.view.refreshColors();
    await this.follow([next]);
    await this.sweep();
    await this.settle();

    const [now] = residuesIn(this.namedPlaces(selectionOfResidue(ref)));
    if (!now) throw new EngineError('cannot-mutate', 'The residue went missing.');
    const gained = await this.sideInteractions(next, now);
    const clashes = overlapsWith(next.structure, { unit: now.unit, atoms: now.atoms }).map(
      ({ atom, other, otherAtom, distance, overlap }) => ({
        atom,
        with: refOf(next.name, next.structure, other.unit, other.element),
        otherAtom,
        distance,
        overlap,
      }),
    );
    this.mutated.set(key, { from, interactions: lost });
    this.lastMutation = {
      residue: now.ref,
      from,
      to: component,
      rotamer: rotamer ?? null,
      clashes,
      lost: lost.filter((one) => !gained.some((other) => isSameInteraction(one, other))),
      gained: gained.filter((one) => !lost.some((other) => isSameInteraction(one, other))),
      selection: selectionOfResidue(now.ref),
    };
    return this.lastMutation;
  }

  mutation(): Mutation | null {
    return this.lastMutation;
  }

  /** What the side chain of a residue does with everything else in its object. */
  private async sideInteractions(
    object: LoadedObject,
    residue: ResidueAtoms,
  ): Promise<Interaction[]> {
    const { unit, atoms, structure } = residue;
    const { label_atom_id } = unit.model.atomicHierarchy.atoms;
    const side = atoms.filter(
      (atom) => !/^(N|CA|C|O|OXT|H|H1|H2|H3|HA|HA2|HA3)$/.test(label_atom_id.value(atom)),
    );
    if (side.length === 0) return [];
    await this.plugin.runTask(
      Task.create('Find what can interact', (ctx) => prepareContacts(ctx, unit.model)),
    );
    const mine = atomsOf(structure, unit, side);
    const others = Atoms.subtract(Atoms.all(structure), atomsOf(structure, unit, atoms));
    const found = contactsBetween(
      [{ object: object.id, atoms: mine }],
      [{ object: object.id, atoms: others }],
      CONTACT_KINDS,
    );
    return listOf(
      { name: 'mutation', found },
      measuring.locateIn(new Map([[object.id, structure]])),
      new Map([[object.id, { name: object.name, structure }]]),
    );
  }

  disulfides(selection: string): readonly Disulfide[] {
    const places = this.namedPlaces(selection);
    const chosen = new Set(residuesIn(places).map(({ key }) => key));
    return disulfidesIn(residuesIn(this.wholeOf(places)))
      .filter(({ keys }) => keys.some((key) => chosen.has(key)))
      .map(({ from, to, distance, dihedral }) => ({ from, to, distance, dihedral }));
  }

  distances(selection: string, between: 'trace' | 'closest'): DistanceMap {
    const places = this.matchSome(selection).map(({ object, atoms }) => ({
      object: object.id,
      name: object.name,
      atoms: Atoms.intersect(atoms, object.classes.polymer),
    }));
    const residues = residuesIn(places);
    if (residues.length < 2 || residues.length > MOST_MAPPED) {
      throw new EngineError(
        'cannot-analyse',
        residues.length < 2
          ? 'A contact map needs at least two residues of a protein or nucleic acid.'
          : `That is ${residues.length.toLocaleString('en-US')} residues. A contact map can have at most ${MOST_MAPPED.toLocaleString('en-US')}.`,
      );
    }
    return {
      residues: residues.map(({ ref }) => ref),
      distances: distancesBetween(residues, between),
    };
  }

  async removeAtoms(selection: string): Promise<number> {
    const matches = this.matchSome(selection);
    for (const { object, atoms } of matches) await this.take(object, atoms);
    return matches.reduce((sum, { atoms }) => sum + Atoms.size(atoms), 0);
  }

  private async take(object: LoadedObject, atoms: Atoms): Promise<void> {
    if (Atoms.isEmpty(Atoms.subtract(Atoms.all(object.structure), atoms))) {
      return this.remove(object.name);
    }
    const kept = new Map(
      Array.from(flagsOf(atoms), ([copy, taken]) => {
        const before = object.kept?.get(copy);
        return [copy, taken.map((flag, atom) => (flag ? 0 : (before?.[atom] ?? 1)))];
      }),
    );
    await this.redraw(object, { kept });
  }

  async setState(name: string, state: number): Promise<void> {
    const object = this.get(name);
    // Movements have something between their states. Without our renderer, go to the nearest.
    const nearest = object.path ? Math.round(state) : state;
    checkState(object, nearest);
    const between = this.canGlide(name) && state !== nearest;
    const before = object.place;
    object.moving = false;
    delete object.place;
    if (between) object.place = state;
    if (nearest !== object.state) await this.redraw(object, { state: nearest });
    else if (before !== object.place || object.path) await this.settle();
  }

  async setAssembly(name: string, assembly: string | null): Promise<void> {
    const object = this.get(name);
    const { assemblies } = object.summary;
    if (assembly !== null && !assemblies.some(({ id }) => id === assembly)) {
      const has =
        assemblies.length === 0
          ? 'has no assembly other than what its file lists'
          : `has ${assemblies.length === 1 ? 'only assembly' : 'assemblies'} ${assemblies.map(({ id }) => id).join(', ')}`;
      throw new EngineError('unknown-assembly', `“${object.name}” ${has}.`);
    }
    if (assembly !== object.assembly) await this.redraw(object, { assembly });
    this.fit([this.get(name)]);
  }

  // ── Movements ────────────────────────────────────────────────────────────

  async morph(wanted: string, from: string, to: string, states: number): Promise<MorphSummary> {
    const called = wanted.toLowerCase();
    if (this.membersOf(wanted)) throw taken(wanted, 'group');
    if (this.measurementCalled(wanted)) throw taken(wanted, 'measurement');
    if (this.contacts.called(wanted)) throw taken(wanted, 'interactions');
    if (this.maps.called(wanted)) throw taken(wanted, 'density map');
    const previous = [...this.loaded.values()].find((one) => one.name.toLowerCase() === called);
    const name = previous?.name ?? wanted;
    const named = [from, to].map((one) => this.matchOne(one, 'start or end a movement with'));
    if (named[0]!.object === named[1]!.object) {
      throw new EngineError('cannot-align', 'A movement needs two objects, one for either end.');
    }
    if (named.some(({ object }) => object === previous)) {
      throw new EngineError('cannot-align', 'Give the movement a name that neither end has.');
    }
    const dry = named.map(({ object, atoms }) => ({
      object,
      atoms: Atoms.subtract(atoms, object.classes.water),
    }));
    // Copies of a chain share their places in the file, so what moves can't have any.
    // A file can also list only half of what the other has, which would then be half a movement.
    const [copied, other] = dry.map(({ object }) => countCopies(object.structure) > 1);
    const [few, many] = dry.map(({ atoms }) => countChains(atoms));
    if (copied || (!other && few! < many!)) dry.reverse();
    const [first, second] = dry as [Match, Match];
    if (countCopies(first.object.structure) > 1) {
      throw new EngineError(
        'cannot-align',
        'Both are assemblies, which repeat their chains. Set the assembly of one of them to off.',
      );
    }
    const { object } = first;
    const model = object.structure.models[0]!;
    const onTheWay = pathBetween(model, first.atoms, await this.wholeLike(first, second), states);
    const visited = await this.plugin.runTask(
      Task.create('Add what comes on the way', (ctx) =>
        visit(ctx, model, onTheWay, linksIn(object.structure)),
      ),
    );
    const { path } = visited;
    const trajectory = await this.give(trajectoryAlong(visited.model, visited.links, path.places));
    const between = [object.name, second.object.name] as const;
    const source: Source = {
      name,
      title: `From ${between.join(' to ')}, with calculated shapes in between`,
      experiment: null,
      origin: object.origin ?? originOf(model),
      data: trajectory.ref,
      trajectory,
      states,
      path: { ...path, between },
    };
    const { drawing, assigned } = object;
    const flags = new Map([...flagsOf(first.atoms).keys()].map((copy) => [copy, path.kept]));
    const kept = { flags, from: visited.model, sameCopies: true };
    try {
      const start = { state: 1, assembly: null, drawing, assigned, kept };
      const drawn = await this.draw(source, start);
      const { matches, parents } = visited;
      const shown = await this.dress(source, object, drawn, matches, parents);
      const guests = atomsFlagged(drawn.structure, path.arriving);
      if (!Atoms.isEmpty(guests)) {
        const guest = { object: { ...source, ...drawn }, atoms: guests };
        await this.paint({ kind: 'element', keepCarbons: false }, [guest]);
        // Two or three atoms would get lost as sticks.
        const small = visited.path.guests.every(({ atoms }) => atoms.length <= FEW);
        if (small && REPRESENTATIONS.some((one) => overlaps(drawn.view.atomsIn(one), guests))) {
          const spheres = drawn.view.atomsIn('spheres');
          await drawn.view.setLayer('spheres', spheres ? Atoms.union(spheres, guests) : guests);
        }
        await drawn.view.refreshColors();
      }
      this.named.forget(name);
      this.add({ ...source, ...drawn, drawing, group: null }, shown);
    } catch (cause) {
      await this.discard(trajectory.ref);
      throw cause;
    }
    if (previous) await this.withdraw(previous);
    // They would hide what moves.
    for (const { object: end } of dry) this.switchTo(this.get(end.name), false);
    this.fit([this.get(name)]);
    await this.settle();
    const { chains, leftOut, rmsd, farthest } = path;
    return {
      name,
      from: between[0],
      to: between[1],
      chains,
      leftOut,
      arriving: componentsAmong(visited.model, path.arriving),
      leaving: componentsAmong(visited.model, path.leaving),
      rmsd,
      farthest,
    };
  }

  /** A file can list half of a molecule that is whole in the other. Then use its assembly. */
  private async wholeLike(first: Match, { object, atoms }: Match): Promise<Atoms> {
    const wanted = countChains(first.atoms);
    if (countChains(atoms) >= wanted || object.assembly !== null) return atoms;
    if (Atoms.size(atoms) + Atoms.size(object.classes.water) < object.structure.elementCount) {
      return atoms;
    }
    const model = object.structure.models[0]!;
    for (const { id } of object.summary.assemblies) {
      const whole = await this.plugin.runTask(
        StructureSymmetry.buildAssembly(Structure.ofModel(model), id),
      );
      const dry = Atoms.subtract(Atoms.all(whole), classifyAtoms(whole).water);
      if (countChains(dry) === wanted) return dry;
    }
    return atoms;
  }

  private moverOf(id: number): Mover | null {
    const object = [...this.loaded.values()].find((one) => one.id === id);
    if (!object?.path) return null;
    return { ...object, path: object.path, matrix: placeInScene(object) };
  }

  /** What an object looks like in another state, for the shapes that it has there. */
  private async drawOnTheWay(id: number, state: number): Promise<ObjectView> {
    const object = [...this.loaded.values()].find((one) => one.id === id)!;
    const { assembly, drawing, matrix, assigned, view, structure, shown } = object;
    const from = structure.models[0]!;
    const kept = object.kept && { flags: object.kept, from, sameCopies: true };
    const drawn = await this.draw(object, { state, assembly, drawing, kept, matrix, assigned });
    const matches = matchAtoms(from, drawn.structure.models[0]!)!;
    const layers = view.shown().filter(([representation]) => !FOLLOWS.has(representation));
    await this.dress(object, { structure, shown, view: { shown: () => layers } }, drawn, matches);
    return drawn.view;
  }

  canGlide(name: string): boolean {
    return this.stage.glides && this.get(name).path !== undefined;
  }

  async setMoving(name: string, moving: boolean): Promise<void> {
    const object = this.get(name);
    if (!object.path) {
      throw new EngineError(
        'unknown-state',
        `“${object.name}” isn’t a movement. Make one with morph.`,
      );
    }
    if (moving === (object.moving ?? false)) return;
    const mover = this.moverOf(object.id);
    if (moving || !mover) {
      object.moving = moving;
      delete object.place;
      return this.settle();
    }
    const state = await this.glides.rest(mover);
    object.moving = false;
    if (state === object.state) await this.settle();
    else await this.redraw(object, { state });
  }

  /** Have objects move that should, once everything is drawn. */
  private async moveAll(): Promise<void> {
    if (!this.stage.glides) return;
    for (const { id, enabled, moving, place } of [...this.loaded.values()]) {
      const mover = this.moverOf(id);
      if (!mover) continue;
      if (enabled && (moving || place !== undefined)) await this.glides.prepare(mover);
      if (enabled && moving) this.glides.play(mover);
      else this.glides.hold(mover, place === undefined ? undefined : place - 1);
    }
  }

  /** Whether an object is anywhere else than what is known of it says. */
  private isOnTheWay(id: number): boolean {
    const object = [...this.loaded.values()].find((one) => one.id === id);
    return this.stage.glides && !!object && (!!object.moving || object.place !== undefined);
  }

  /** How much of an atom there is, which can come or go on the way, from 0 to 1. */
  private presenceOf(id: number, atom: number): number {
    const object = [...this.loaded.values()].find((one) => one.id === id);
    if (!object?.path) return 1;
    const { arriving, leaving } = object.path;
    if (!arriving[atom] && !leaving[atom]) return 1;
    const place = this.glides.placeOf(id) ?? object.state - 1;
    const share = place / (object.states - 1);
    return presenceAt(arriving[atom] ? share : 1 - share);
  }

  private moved({ name }: Mover, place: number): void {
    this.placeLamps();
    this.placeLens();
    if (this.fieldNow) this.placeField();
    if (this.hollowsNow) this.placeHollows();
    this.canvas().requestDraw();
    this.events.emit('glide', { name, place: place + 1 });
  }

  /** How far the middle of some atoms has gone since the state that their object is drawn in. */
  private driftOf(id: number, atoms: readonly number[]): Vec3 {
    const drift: [number, number, number] = [0, 0, 0];
    const place = this.glides.placeOf(id);
    const mover = place === null ? null : this.moverOf(id);
    if (!mover || atoms.length === 0) return drift;
    const { path, state, matrix } = mover;
    const first = Math.min(Math.floor(place!), mover.states - 1);
    const [a, b] = [path.places[first]!, path.places[Math.min(first + 1, mover.states - 1)]!];
    const [home, share] = [path.places[state - 1]!, place! - first];
    for (const atom of atoms) {
      for (let k = 3 * atom, axis = 0; axis < 3; k++, axis++) {
        drift[axis]! += (a[k]! + (b[k]! - a[k]!) * share - home[k]!) / atoms.length;
      }
    }
    if (!matrix) return drift;
    const [x, y, z] = drift;
    const turned = (row: number) => matrix[row]! * x + matrix[row + 4]! * y + matrix[row + 8]! * z;
    return [turned(0), turned(1), turned(2)];
  }

  async setAllStates(name: string, all: boolean): Promise<void> {
    const object = this.get(name);
    if (all === object.allStates) return;
    if (!all) {
      this.loaded.set(object.name, { ...object, allStates: false, others: [] });
      for (const { view } of object.others) await view.remove();
      return this.changed();
    }
    if (object.states === 1) {
      throw new EngineError('unknown-state', `“${object.name}” has only one state.`);
    }
    if (object.states * object.structure.elementCount > MOST_ATOMS_AT_ONCE) {
      throw new EngineError(
        'too-many-states',
        `“${object.name}” has too many states to draw at once: ${object.states}.`,
      );
    }
    const others = await this.drawOthers(object);
    this.loaded.set(object.name, { ...object, allStates: true, others });
    await this.changed();
  }

  private async drawOthers(object: LoadedObject): Promise<Other[]> {
    const others: Other[] = [];
    const { assembly, drawing, matrix, assigned } = object;
    const from = object.structure.models[0]!;
    const kept = object.kept && { flags: object.kept, from, sameCopies: true };
    try {
      for (let state = 1; state <= object.states; state++) {
        if (state === object.state) continue;
        const drawn = await this.draw(object, {
          state,
          assembly,
          drawing,
          kept,
          matrix,
          assigned,
        });
        const matches = matchAtoms(from, drawn.structure.models[0]!);
        if (!matches) {
          await drawn.view.remove();
          throw new EngineError(
            'too-many-states',
            `The states of “${object.name}” are different molecules, so Heme can’t draw them together.`,
          );
        }
        others.push({ ...drawn, matches });
        await this.dress(object, object, drawn, matches);
        if (!object.enabled) drawn.view.setVisible(false);
      }
    } catch (cause) {
      for (const { view } of others) await view.remove();
      throw cause;
    }
    return others;
  }

  /** The other states that are drawn look like the current one again, after that has changed. */
  private async follow(objects: readonly LoadedObject[]): Promise<void> {
    for (const object of objects) {
      for (const other of object.others) {
        await this.dress(object, object, other, other.matches);
        await other.view.refreshColors();
        await other.view.refreshLabels();
      }
    }
  }

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    const selection = this.selectionCalled(name);
    if (selection) {
      if (enabled) this.named.active = selection;
      else if (this.named.active === selection) this.named.active = null;
      return this.selectionsChanged();
    }
    if (this.measurementCalled(name)) {
      this.measured = this.measured.map((one) => (isCalled(one, name) ? { ...one, enabled } : one));
      return this.settle();
    }
    if (this.contacts.called(name)) {
      this.contacts.change(name, () => ({ enabled }));
      return this.settle();
    }
    if (this.maps.called(name)) {
      this.maps.enable(name, enabled);
      return this.settle();
    }
    const members = this.membersOf(name);
    if (!members) this.switchTo(this.get(name), enabled);
    else if (enabled) {
      const some = members.filter((object) => object.wasOn);
      for (const object of some.length > 0 ? some : members) this.switchTo(object, true);
    } else {
      for (const object of members) {
        object.wasOn = object.enabled;
        this.switchTo(object, false);
      }
    }
    await this.maps.draw();
    await this.changed();
  }

  private switchTo(object: LoadedObject, on: boolean): void {
    object.enabled = on;
    for (const view of viewsOf(object)) view.setVisible(on);
  }

  // ── Names, groups and their order ────────────────────────────────────────

  async rename(name: string, to: string): Promise<void> {
    const selection = this.selectionCalled(name);
    const members = this.membersOf(name);
    if (name.toLowerCase() !== to.toLowerCase()) this.checkFree(to);
    if (selection) {
      this.named.rename(selection, to);
      return this.selectionsChanged();
    }
    if (this.measurementCalled(name)) {
      this.measured = this.measured.map((one) =>
        isCalled(one, name) ? { ...one, name: to } : one,
      );
      return this.settle();
    }
    if (this.contacts.called(name)) {
      this.contacts.change(name, () => ({ name: to }));
      return this.settle();
    }
    if (this.maps.called(name)) {
      this.maps.rename(name, to);
      return this.settle();
    }
    if (members) for (const object of members) object.group = to;
    else {
      const object = this.get(name);
      const all = [...this.loaded.values()];
      this.loaded.clear();
      for (const one of all) {
        if (one === object) this.loaded.set(to, { ...one, name: to });
        else this.loaded.set(one.name, one);
      }
      this.named.renameObject(object.name, to);
    }
    await this.changed();
  }

  setGroup(names: readonly string[], group: string | null): void {
    const objects = names.map((name) => this.get(name));
    if (group !== null) {
      const members = this.membersOf(group);
      if (!members) {
        this.checkFree(group);
        this.moveTo(objects, 'current');
      }
      const called = members?.[0]!.group ?? group;
      // New ones go last.
      const added = objects.filter((object) => !members?.includes(object));
      if (members) this.arrange([...this.without(added), ...added]);
      for (const object of objects) object.group = called;
    } else for (const object of objects) object.group = null;
    this.arrange([...this.loaded.values()]);
    this.announce();
  }

  order(names: readonly string[], location: 'current' | 'top' | 'bottom'): void {
    this.moveTo(
      names.map((name) => this.get(name)),
      location,
    );
    this.announce();
  }

  private without(objects: readonly LoadedObject[]): LoadedObject[] {
    return [...this.loaded.values()].filter((object) => !objects.includes(object));
  }

  private moveTo(objects: readonly LoadedObject[], location: 'current' | 'top' | 'bottom'): void {
    const all = [...this.loaded.values()];
    const rest = this.without(objects);
    const first = all.findIndex((object) => objects.includes(object));
    const at = { top: 0, bottom: rest.length, current: first }[location];
    this.arrange([...rest.slice(0, at), ...objects, ...rest.slice(at)]);
  }

  /** List `objects` in this order, but with those of a group together where its first one is. */
  private arrange(objects: readonly LoadedObject[]): void {
    this.loaded.clear();
    for (const object of objects) {
      const { group } = object;
      const together = group === null ? [object] : objects.filter((one) => one.group === group);
      for (const one of together) this.loaded.set(one.name, one);
    }
  }

  /** The objects of a group, or null if there is no such group. */
  private membersOf(group: string): LoadedObject[] | null {
    const wanted = group.toLowerCase();
    const members = [...this.loaded.values()].filter((o) => o.group?.toLowerCase() === wanted);
    return members.length > 0 ? members : null;
  }

  private selectionCalled(name: string): string | undefined {
    return this.named.names().find((one) => one.toLowerCase() === name.toLowerCase());
  }

  private checkFree(name: string): void {
    const wanted = name.toLowerCase();
    if ([...this.loaded.keys()].some((object) => object.toLowerCase() === wanted)) {
      throw taken(name, 'object');
    }
    if (this.membersOf(name)) throw taken(name, 'group');
    if (this.selectionCalled(name)) throw taken(name, 'selection');
    if (this.measurementCalled(name)) throw taken(name, 'measurement');
    if (this.contacts.called(name)) throw taken(name, 'interactions');
    if (this.maps.called(name)) throw taken(name, 'density map');
  }

  objects(): readonly ObjectSummary[] {
    return [...this.loaded.values()].map((object) => ({
      ...object.summary,
      name: object.name,
      title: object.title || object.summary.title || object.name,
      enabled: object.enabled,
      states: object.states,
      state: object.state,
      assembly: object.assembly,
      unitCell:
        hasUnitCell(object.structure) && !placeInScene(object) ? object.view.hasUnitCell() : null,
      drawing: object.drawing,
      legends: legendsFor([object], this.isLight()),
      parts: describeParts(object.parts, object.view.visible()),
      experiment: object.path ? CALCULATED : (object.experiment ?? object.summary.experiment),
      ...(countCopies(object.structure) > 1 ? { copies: countCopies(object.structure) } : {}),
      group: object.group,
      allStates: object.allStates,
      ...(object.path ? { between: object.path.between, moving: object.moving ?? false } : {}),
      ...(object.place === undefined ? {} : { place: object.place }),
      polymerRepresentations: REPRESENTATIONS.filter((representation) => {
        if (representation === 'labels') return false;
        const atoms = object.view.atomsIn(representation);
        return atoms !== undefined && Atoms.areIntersecting(atoms, object.classes.polymer);
      }),
    }));
  }

  // ── Sequences ────────────────────────────────────────────────────────────

  sequences(name: string): readonly SequenceChain[] {
    return this.sequencesIn(name)?.chains ?? [];
  }

  sequenceLook(name: string, chain: string): SequenceLook | null {
    const sequences = this.sequencesIn(name);
    const found = sequences?.chains.find(({ id }) => id === chain);
    return found ? lookOf(sequences!, found, this.named.activeIn(name)) : null;
  }

  private sequencesIn(name: string): Sequences | null {
    const object = this.loaded.get(name);
    const before = this.sequenced.get(name);
    if (!object) {
      this.sequenced.delete(name);
      return null;
    }
    if (before?.structure === object.structure) return before;
    let next = sequencesOf(object.structure);
    const { chains } = next;
    const same =
      before?.chains.length === chains.length &&
      chains.every((chain, i) => isSameSequence(chain, before.chains[i]!));
    if (same) next = { ...next, chains: before.chains };
    this.sequenced.set(name, next);
    return next;
  }

  point(at: { object: string; atom: number } | null): void {
    const object = at && this.loaded.get(at.object);
    const model = object?.structure.models[0];
    let found: Match | null = null;
    if (object && model) {
      const { index, offsets } = model.atomicHierarchy.residueAtomSegments;
      const residue = index[at.atom as ElementIndex]!;
      const flags = new Uint8Array(model.atomicHierarchy.atoms._rowCount);
      flags.fill(1, offsets[residue], offsets[residue + 1]);
      const atoms = atomsFlagged(object.structure, flags);
      if (!Atoms.isEmpty(atoms)) found = { object, atoms };
    }
    // Leaving the strip for the 3D view, where there may be something new under the pointer.
    if (!found && !this.pointing) return;
    this.pointing = found !== null;
    const info = found && this.describe(found);
    // All copies of the residue light up, so it isn't about one of them.
    this.events.emit('hover', info && { ...info, copy: null });
    this.lightUp(found && { object: found.object, atoms: found.atoms });
  }

  count(selection: string): number {
    return this.match(selection).reduce((sum, { atoms }) => sum + Atoms.size(atoms), 0);
  }

  extent(selection: string): { min: Vec3; max: Vec3 } {
    const positions = positionsOf(this.matchSome(selection).map(({ atoms }) => atoms));
    const [min, max] = [
      [Infinity, Infinity, Infinity],
      [-Infinity, -Infinity, -Infinity],
    ] as const;
    const [low, high] = [[...min], [...max]];
    positions.forEach((value, i) => {
      low[i % 3] = Math.min(low[i % 3]!, value);
      high[i % 3] = Math.max(high[i % 3]!, value);
    });
    return { min: triple(low), max: triple(high) };
  }

  list(selection: string, parts: readonly LabelPart[], most: number): readonly string[] {
    const lines: string[] = [];
    for (const { object, atoms } of this.matchSome(selection)) {
      if (lines.length >= most) break;
      lines.push(...describeEach(atoms, parts, object.name));
    }
    return lines.slice(0, most);
  }

  exportAtoms(selection: string, format: AtomFormat): { text: string; count: number } {
    const parts = this.matchSome(selection).map(({ object, atoms }) => {
      // What isn't there in this state doesn't belong in its file.
      const { path, structure, state, states } = object;
      if (!path) return { name: object.name, atoms };
      const absent = state === 1 ? path.arriving : state === states ? path.leaving : null;
      const there = absent ? Atoms.subtract(atoms, atomsFlagged(structure, absent)) : atoms;
      return { name: object.name, atoms: there };
    });
    const count = parts.reduce((sum, { atoms }) => sum + Atoms.size(atoms), 0);
    return { text: exportAtoms(parts, format), count };
  }

  async show(representation: Representation, selection: string): Promise<void> {
    const matches = this.matchSome(selection);
    for (const { object, atoms } of matches) {
      const shown = object.view.atomsIn(representation);
      await object.view.setLayer(representation, shown ? Atoms.union(shown, atoms) : atoms);
    }
    await this.follow(matches.map(({ object }) => object));
    await this.changed();
  }

  async hide(representation: Representation | null, selection: string): Promise<void> {
    const hidden = representation ? [representation] : REPRESENTATIONS;
    const matches = this.matchSome(selection);
    for (const { object, atoms } of matches) {
      for (const layer of hidden) {
        const shown = object.view.atomsIn(layer);
        if (shown) await object.view.setLayer(layer, Atoms.subtract(shown, atoms));
      }
    }
    await this.follow(matches.map(({ object }) => object));
    await this.changed();
  }

  async setColor(coloring: Coloring, selection: string): Promise<void> {
    const matches = this.matchSome(selection);
    // The same column holds B-factors in one file and confidence in another.
    const [measured, predicted] = [false, true].map((wanted) =>
      matches.filter(({ object }) => object.summary.predicted === wanted),
    ) as [Match[], Match[]];
    const groups = coloring.kind === 'b_factor' ? [measured, predicted] : [matches];
    let painted = 0;
    for (const group of groups) {
      if (group.length > 0) painted += await this.paint(coloring, group);
    }
    const needed = painted === 0 && neededFor(coloring);
    if (needed) {
      const text = selection.trim() ? `Nothing in “${selection.trim()}”` : 'Nothing here';
      throw new EngineError('nothing-to-color', `${text} ${needed}.`);
    }
    for (const { object } of matches) await object.view.refreshColors();
    await this.follow(matches.map(({ object }) => object));
    await this.changed();
  }

  async label(selection: string, parts: readonly LabelPart[]): Promise<number> {
    const matches = this.matchSome(selection);
    let count = 0;
    for (const { object, atoms } of matches) {
      count += applyLabels(atoms, parts, object.name);
      const shown = object.view.atomsIn('labels') ?? Atoms.none(object.structure);
      const wanted = parts.length > 0 ? Atoms.union(shown, atoms) : Atoms.subtract(shown, atoms);
      await object.view.setLayer('labels', wanted);
      await object.view.refreshLabels();
    }
    await this.follow(matches.map(({ object }) => object));
    await this.changed();
    return count;
  }

  async offsetLabels(target: string, offset: Vec3): Promise<number> {
    const way = MolVec3.create(...offset);
    if (this.measurementCalled(target)) {
      this.measured = this.measured.map((one) =>
        isCalled(one, target) ? { ...one, offset: MolVec3.magnitude(way) > 0 ? way : null } : one,
      );
      await this.settle();
      return 1;
    }
    const matches = this.matchSome(target);
    let count = 0;
    for (const { object, atoms } of matches) {
      const moved = offsetLabels(atoms, way);
      if (moved > 0) await object.view.moveLabels();
      count += moved;
    }
    if (count === 0) {
      throw new EngineError('nothing-selected', `Nothing in “${target}” has a label.`);
    }
    await this.follow(matches.map(({ object }) => object));
    return count;
  }

  labelOffset(target: string): Vec3 {
    const measurement = this.measurementCalled(target);
    if (measurement) return triple(measurement.offset ?? [0, 0, 0]);
    for (const { atoms } of this.matchSome(target)) {
      let found: Vec3 | null = null;
      Atoms.forEachLocation(atoms, ({ unit, element }) => {
        const label = found ? undefined : labelOf(unit.model, element);
        if (label) found = triple(label.offset ?? [0, 0, 0]);
      });
      if (found) return found;
    }
    throw new EngineError('nothing-selected', `Nothing in “${target}” has a label.`);
  }

  dragLabels(on: boolean): void {
    if (on === (this.dragging !== null)) return;
    this.dragging?.dispose();
    this.dragging = on ? this.startDragging() : null;
  }

  private startDragging(): LabelDragging<Label> {
    /** What to go back to: the command that follows is what moves the label for good. */
    let before: { labels: SavedLabels } | { measured: readonly measuring.Measurement[] } | null =
      null;
    let drawing = false;
    let next: (() => Promise<void>) | null = null;
    // The pointer can move faster than labels are drawn, and then only the latest place matters.
    const redraw = async (work: () => Promise<void>) => {
      next = work;
      if (drawing) return;
      drawing = true;
      try {
        while (next) {
          const now: () => Promise<void> = next;
          next = null;
          await now();
        }
      } finally {
        drawing = false;
      }
    };
    const { host } = this;
    return new LabelDragging<Label>(host, this.canvas().camera, {
      labels: () => this.labelsDrawn(),
      move: ({ of }, by) => {
        if ('measurement' in of) {
          before ??= { measured: this.measured };
          const usual = this.measurementCalled(of.measurement);
          if (!usual || !('measured' in before)) return;
          const was = before.measured.find((one) => one.name === of.measurement)?.offset;
          const offset = MolVec3.add(MolVec3(), was ?? MolVec3.zero(), by);
          this.measured = this.measured.map((one) => (one === usual ? { ...one, offset } : one));
          return void redraw(() => this.drawMeasurements());
        }
        const { object, unit, atom } = of;
        before ??= { labels: saveLabels(unit.model) };
        if (!('labels' in before)) return;
        const offset = this.draggedTo(before.labels.get(atom)?.offset, unit, by);
        restoreLabels(unit.model, before.labels);
        const flags = new Uint8Array(unit.model.atomicHierarchy.atoms._rowCount);
        flags[atom] = 1;
        offsetLabels(atomsFlagged(object.structure, flags), offset);
        void redraw(() => object.view.moveLabels());
      },
      drop: ({ of }, by) => {
        const was = before;
        before = null;
        if (!was) return;
        if ('measurement' in of) {
          if (!('measured' in was)) return;
          this.measured = was.measured;
          if (!by) return void redraw(() => this.drawMeasurements());
          const old = this.measurementCalled(of.measurement)?.offset ?? MolVec3.zero();
          const offset = triple(MolVec3.add(MolVec3(), old, by));
          return this.events.emit('labelDrop', { target: of.measurement, offset });
        }
        const { object, unit, atom } = of;
        if (!('labels' in was)) return;
        restoreLabels(unit.model, was.labels);
        if (!by) return void redraw(() => object.view.moveLabels());
        const one = { unit, indices: OrderedSet.ofSingleton(unitIndexOf(unit, atom)) };
        const info = this.describe({ object, atoms: Atoms(object.structure, [one]) })!;
        const offset = triple(this.draggedTo(was.labels.get(atom)?.offset, unit, by));
        // The copies of an assembly share their labels.
        const target = expressionFor({ ...info, copy: null }, 'atom');
        this.events.emit('labelDrop', { target, offset });
      },
    });
  }

  private draggedTo(from: MolVec3 | undefined, unit: Unit, by: MolVec3): MolVec3 {
    return MolVec3.add(MolVec3(), from ?? MolVec3.zero(), inFile(unit, by));
  }

  /** What `LabelDragging` can take hold of. Measurements with many values have no place for each. */
  private labelsDrawn(): Label[] {
    const labels: Label[] = [];
    for (const object of this.loaded.values()) {
      const atoms = object.enabled && object.view.labelled();
      if (!atoms) continue;
      const scale = object.drawing.labelScale;
      Atoms.forEachLocation(atoms, ({ unit, element }) => {
        const label = labelOf(unit.model, element);
        if (!label) return;
        const { text, level } = label;
        labels.push({
          text,
          at: placeOf(MolVec3(), unit, element, label),
          lift: LIFT[level],
          height: SIZE[level] * scale,
          of: { object, unit, atom: element },
        });
      });
    }
    const points = this.pointsOf();
    for (const one of this.measured) {
      if (!one.enabled) continue;
      const drawn = measuring.draw(one, points(one)).labels;
      if (drawn.length !== 1) continue;
      const { text, at } = drawn[0]!;
      const height = LETTERS * this.usual.labelScale;
      labels.push({ text, at, lift: VALUE_LIFT, height, of: { measurement: one.name } });
    }
    return labels;
  }

  /** Returns how many atoms got a colour. `range` keeps an earlier scale. */
  private async paint(
    coloring: Coloring,
    matches: readonly (Pick<Match, 'atoms'> & { object: Colored })[],
    range?: Range,
  ): Promise<number> {
    const names = [...this.loaded.keys()];
    const parts = matches.map(({ object, atoms }): Part => ({
      atoms,
      name: object.name,
      // One that is still being loaded comes last.
      index: names.includes(object.name) ? names.indexOf(object.name) : names.length,
      chains: object.summary.chains,
      state: object.state,
      states: object.states,
    }));
    const deviations =
      coloring.kind === 'deviation' && this.comparing
        ? deviationsOf(this.comparing, this.comparedObjects(this.comparing))
        : undefined;
    const potentials = new Map<Model, Float32Array>();
    if (coloring.kind === 'electrostatic') {
      for (const { object } of matches) await addPotentials(potentials, object.structure);
    }
    const { palette } = this.options;
    const paint = preparePaint(coloring, parts, { palette, potentials, deviations, range });
    return parts.reduce((sum, { atoms }) => sum + apply(paint, atoms), 0);
  }

  async setDrawing(change: Partial<DrawingOptions>, name?: string): Promise<void> {
    const objects = name === undefined ? [...this.loaded.values()] : [this.get(name)];
    if (name === undefined) this.usual = { ...this.usual, ...change };
    for (const object of objects) {
      object.drawing = { ...object.drawing, ...change };
      for (const view of viewsOf(object)) await view.setOptions(object.drawing);
    }
    // Their values look like the labels.
    if (name === undefined) await this.drawMeasurements();
    await this.changed();
  }

  drawing(name?: string): DrawingOptions {
    return name === undefined || name === 'all' ? this.usual : this.get(name).drawing;
  }

  async setUnitCell(visible: boolean, selection: string): Promise<void> {
    const objects = this.matchSome(selection).map(({ object }) => object);
    const crystals = objects.filter(({ structure }) => hasUnitCell(structure));
    // The cell belongs to where the crystal was.
    const able = crystals.filter((object) => !placeInScene(object));
    if (able.length === 0 && crystals.length > 0) {
      throw new EngineError(
        'no-unit-cell',
        'It was moved out of its unit cell to fit something else.',
      );
    }
    if (able.length === 0) {
      const names = objects.map(({ name }) => `“${name}”`).join(', ');
      throw new EngineError('no-unit-cell', `There is no unit cell for ${names}: not a crystal.`);
    }
    for (const { view } of able) await view.setUnitCell(visible);
    await this.changed();
  }

  // ── Selections ───────────────────────────────────────────────────────────

  select(name: string, selection: string): SelectionSummary {
    if (this.selectionCalled(name) !== name) this.checkFree(name);
    const parts = this.match(selection).map(({ object, atoms }) => ({
      object: object.name,
      atoms,
    }));
    this.named.set(name, parts);
    this.selectionsChanged();
    return this.selections().find((s) => s.name === name)!;
  }

  deselect(): void {
    this.named.active = null;
    this.selectionsChanged();
  }

  selections(): readonly SelectionSummary[] {
    return this.named.names().map((name) => ({
      name,
      active: name === this.named.active,
      ...measure(this.atomsIn(name)),
    }));
  }

  private atomsIn(selection: string): Atoms[] {
    return Array.from(this.loaded.values(), ({ name, structure }) =>
      this.named.atomsOf(selection, name, structure),
    ).filter((atoms) => !Atoms.isEmpty(atoms));
  }

  private selectionsChanged(): void {
    this.markSelection();
    this.events.emit('selections', this.selections());
  }

  /** Marks belong to what is drawn, so they have to be made again whenever that changes. */
  private markSelection(): void {
    const canvas = this.canvas();
    canvas.mark({ loci: EveryLoci }, MarkerAction.Deselect);
    if (!this.named.active) return;
    for (const object of this.loaded.values()) {
      const atoms = this.named.atomsOf(this.named.active, object.name, object.structure);
      if (Atoms.isEmpty(atoms)) continue;
      for (const loci of everywhere(object, atoms)) canvas.mark({ loci }, MarkerAction.Select);
    }
  }

  // ── The camera ───────────────────────────────────────────────────────────

  zoom(selection: string, buffer?: number): void {
    if (!selection.trim() && buffer === undefined) {
      this.toShow('');
      return this.rig.showAll(this.sphereOfAll(), VIEW_CHANGE_MS);
    }
    const { center, radius } = boundingSphere(this.toShow(selection));
    const room = buffer ?? MARGIN;
    this.rig.zoom({ center, radius: Math.max(1, radius + room) }, VIEW_CHANGE_MS);
  }

  center(selection: string): void {
    this.rig.center(boundingSphere(this.toShow(selection)).center, VIEW_CHANGE_MS);
  }

  orient(selection: string): void {
    const atoms = this.toShow(selection);
    const { center, radius } = boundingSphere(atoms);
    const side = principalView(positionsOf(atoms), this.rig.pose());
    if (!selection.trim()) return this.rig.showAll({ center, radius }, VIEW_CHANGE_MS, side);
    this.rig.zoom({ center, radius: radius + MARGIN }, VIEW_CHANGE_MS, side);
  }

  resetView(): void {
    if (this.loaded.size === 0) return;
    const side = { back: MolVec3.create(0, 0, 1), up: MolVec3.create(0, 1, 0) };
    this.rig.showAll(this.sphereOfAll(), VIEW_CHANGE_MS, side);
  }

  turn(axis: Axis, degrees: number, durationMs = VIEW_CHANGE_MS): void {
    if (this.loaded.size > 0) this.rig.turn(axis, degrees, durationMs);
  }

  move(axis: Axis, distance: number, durationMs = VIEW_CHANGE_MS): void {
    if (this.loaded.size > 0) this.rig.move(axis, distance, durationMs);
  }

  magnify(factor: number, durationMs = VIEW_CHANGE_MS): void {
    if (this.loaded.size > 0) this.rig.magnify(factor, durationMs);
  }

  clip(mode: ClipMode, distance: number, selection = ''): void {
    const atoms = this.toShow(selection);
    const { near, far } = this.rig.clipping();
    switch (mode) {
      case 'near':
        return this.rig.setClipping({ near: near + distance });
      case 'far':
        return this.rig.setClipping({ far: far - distance });
      case 'move':
        return this.rig.setClipping({ near: near + distance, far: far - distance });
      case 'slab': {
        let middle = (near - far) / 2;
        if (selection) {
          const { nearest, farthest } = this.rig.depthsOf(positionsOf(atoms));
          middle = (nearest + farthest) / 2;
        }
        return this.rig.setClipping({ near: middle + distance / 2, far: distance / 2 - middle });
      }
      case 'atoms': {
        const { nearest, farthest } = this.rig.depthsOf(positionsOf(atoms));
        return this.rig.setClipping({ near: nearest + distance, far: distance - farthest });
      }
    }
  }

  setClipping(planes: { near?: number; far?: number }): void {
    if (this.loaded.size > 0) this.rig.setClipping(planes);
  }

  getView(): CameraView {
    const { position, target, up, radius } = this.rig.pose();
    const clipping = this.rig.cut();
    return {
      position: triple(position),
      target: triple(target),
      up: triple(up),
      radius,
      clipping,
    };
  }

  setView(view: CameraView, durationMs = VIEW_CHANGE_MS): void {
    this.rig.setView(view, durationMs);
  }

  view(): ViewState {
    return {
      ...this.viewOptions,
      clipping: this.rig.clipping(),
      fieldLegend: this.fieldLegend(),
      hollowsLegend: this.hollowsLegend(),
    };
  }

  async configure(change: Partial<ViewOptions>): Promise<void> {
    const wasLight = this.isLight();
    this.viewOptions = { ...this.viewOptions, ...change };
    const { projection, fieldOfView, fog, axes, motion, background, mouseMode } = this.viewOptions;
    const canvas = this.canvas();
    if (change.projection !== undefined || change.fieldOfView !== undefined) {
      this.rig.setLens(projection, fieldOfView);
    }
    if (change.fog !== undefined) this.rig.setFog(fog);
    if (change.axes !== undefined) {
      const { helper } = canvas.props.camera;
      const shown = {
        name: 'on' as const,
        params: { ...AXES, location: 'bottom-left' as const, showLabels: true },
      };
      canvas.setProps({
        camera: { helper: { ...helper, axes: axes ? shown : { name: 'off', params: {} } } },
      });
    }
    if (change.motion !== undefined) canvas.setProps({ trackball: { animate: MOTIONS[motion] } });
    if (change.background !== undefined) {
      canvas.setProps({ renderer: { backgroundColor: Color(background) } });
      this.setHighlightColor();
    }
    this.shade(this.viewOptions);
    if (change.art) this.stage.setArt(change.art);
    if (Object.keys(change).some((key) => key in DEFAULT_LENS)) this.focusLens();
    if (Object.keys(change).some((key) => key in DEFAULT_LAMP)) await this.drawLamps();
    if (change.fieldSpeed !== undefined) this.stage.setFlowSpeed(change.fieldSpeed);
    if (change.field !== undefined) await this.drawField();
    if (Object.keys(change).some((key) => key in DEFAULT_HOLLOWS)) await this.drawHollows();
    if (change.mouseMode !== undefined) this.controls.setMode(mouseMode);
    this.events.emit('view', this.view());
    await this.applyFinish(this.viewOptions);
    if (this.isLight() !== wasLight) {
      await this.adaptColors(background);
      this.events.emit('objects', this.objects());
      this.events.emit('interactions', this.interactions());
      this.events.emit('densities', this.densities());
    }
  }

  /** Light, shadows and lines around things, which are the same for everything. */
  private shade(options: ViewOptions): void {
    const canvas = this.canvas();
    canvas.setProps({
      renderer: lightingOf(options, canvas.props.renderer),
      postprocessing: effectsOf(options),
    });
  }

  private async applyFinish(options: ViewOptions): Promise<void> {
    const finish = finishOf(options);
    for (const object of this.loaded.values()) {
      for (const view of viewsOf(object)) await view.setFinish(finish);
    }
  }

  private isLight(): boolean {
    return isLight(this.viewOptions.background);
  }

  private async adaptColors(background: Rgb): Promise<void> {
    for (const object of this.loaded.values()) {
      for (const view of viewsOf(object)) await view.setLight(isLight(background));
    }
    await this.drawMeasurements(isLight(background));
    await this.maps.draw(isLight(background));
    this.placeField(isLight(background));
    this.placeHollows(isLight(background));
  }

  /** White stands out on dark backgrounds, and black on light ones. */
  private setHighlightColor(): void {
    const color = Color(this.isLight() ? 0x000000 : 0xffffff);
    const canvas = this.canvas();
    canvas.setProps({
      renderer: { highlightColor: color },
      marking: { highlightEdgeColor: color },
    });
  }

  /** What to look at for `selection`. Without one, that leaves out the waters. */
  private toShow(selection: string): Atoms[] {
    if (selection.trim()) return this.matchSome(selection).map(({ atoms }) => atoms);
    const objects = [...this.loaded.values()];
    if (objects.length === 0) this.matchSome('');
    const enabled = objects.filter((object) => object.enabled);
    return mainParts(enabled.length > 0 ? enabled : objects);
  }

  private sphereOfAll(): { center: MolVec3; radius: number } {
    const cells = [...this.loaded.values()].some((o) => o.enabled && o.view.hasUnitCell());
    if (!cells && !this.maps.isWide()) return boundingSphere(this.toShow(''));
    // What was just drawn joins the scene in the next frame, unless asked to hurry.
    this.canvas().commit(true);
    const { center, radius } = this.rig.visibleSphere();
    return { center, radius: radius + MARGIN };
  }

  private fit(objects: LoadedObject[], durationMs = VIEW_CHANGE_MS): void {
    this.rig.showAll(boundingSphere(mainParts(objects)), durationMs);
  }

  async captureImage({
    background,
    width,
    height,
    shadows,
  }: CaptureOptions = {}): Promise<CapturedImage> {
    this.preparePictures();
    const size = sizeOf(this.stage.size, width, height);
    const { opaquePictures, background: usual } = this.viewOptions;
    const transparent = background === 'transparent' || (!background && !opaquePictures);
    const wanted = typeof background === 'number' ? background : usual;
    const { clientWidth, clientHeight } = this.host;
    const scale = Math.min(size.width / clientWidth, size.height / clientHeight);
    const change = { background: wanted, shadows: shadows ?? this.viewOptions.shadows };
    return this.posing(change, async () => {
      const image = await this.stage.picture(size, { transparent });
      const enabled = [...this.loaded.values()].filter((object) => object.enabled);
      const light = isLight(wanted);
      const lines = interactionLegend(this.interactionsOn(light));
      const maps = densityLegend(this.maps.summaries(light));
      const field = this.fieldLegend(light);
      const hollows = this.hollowsLegend(light);
      const legends = [
        ...legendsFor(enabled, light),
        ...(lines ? [lines] : []),
        ...(maps ? [maps] : []),
        ...(field ? [field] : []),
        ...(hollows ? [hollows] : []),
      ];
      return { image, legends, light, scale };
    });
  }

  private preparePictures(): void {
    if (this.captured) return;
    this.captured = true;
    // Pictures are taken with a camera of their own, which would forget the clipping planes.
    this.rig.overridePlanes(this.stage.pictureCamera);
  }

  /**
   * Do `work` with other options, and without marks on what is selected or under the pointer. The
   * view itself doesn't show that in passing.
   */
  private async posing<T>(change: Partial<ViewOptions>, work: () => Promise<T>): Promise<T> {
    const canvas = this.canvas();
    const usual = this.viewOptions;
    const options = { ...usual, ...change };
    const wear = async (worn: ViewOptions) => {
      canvas.setProps({ renderer: { backgroundColor: Color(worn.background) } });
      this.shade(worn);
      await this.applyFinish(worn);
      if (options.background !== usual.background) await this.adaptColors(worn.background);
    };
    const { marking, renderer } = canvas.props;
    const [marks, tint] = [marking.enabled, renderer.colorMarker];
    canvas.pause(true);
    this.glides.freeze(true);
    // Pictures show where the camera is going, not where it happens to be on the way.
    this.setView(this.getView(), 0);
    try {
      canvas.setProps({ marking: { enabled: false }, renderer: { colorMarker: false } });
      await wear(options);
      return await work();
    } finally {
      canvas.setProps({ marking: { enabled: marks }, renderer: { colorMarker: tint } });
      await wear(usual);
      this.glides.freeze(false);
      canvas.animate();
    }
  }

  async film({ shot, width, height, frameRate, signal, onFrame }: FilmOptions): Promise<void> {
    this.preparePictures();
    const before = this.snapshot();
    try {
      await this.posing({ motion: 'still' }, async () => {
        const moves = this.moves(shot, frameRate);
        const round = shot.kind === 'movement' ? shot.seconds : undefined;
        if (round !== undefined) await this.startMovements();
        const count = framesOfShot(shot, frameRate);
        await this.stage.film({ width, height }, async (frame) => {
          for (let index = 0; index < count; index++) {
            signal.throwIfAborted();
            await moves(index);
            if (index > 0) {
              this.glides.step(1 / frameRate, round);
              this.stage.stepFlow(1 / frameRate, count / frameRate);
            }
            await onFrame({ pixels: await frame(), index, count });
            // Let the page say how far it is, and hear that someone wants to stop.
            await new Promise((resolve) => setTimeout(resolve));
          }
        });
      });
    } finally {
      await this.restore(before, { camera: false });
      this.setView((before as SavedScene).camera, 0);
      this.release(before);
    }
  }

  /** For a movie of nothing but movements. It starts where they do. */
  private async startMovements(): Promise<void> {
    const all = [...this.loaded.values()].filter(({ enabled, path }) => enabled && path);
    if (all.length === 0 || !this.stage.glides) {
      throw new EngineError(
        'unknown-state',
        'Nothing that is shown moves. Make a movement with morph.',
      );
    }
    for (const object of all) {
      object.moving = true;
      delete object.place;
    }
    await this.settle();
    this.glides.rewind();
  }

  /** Something that puts the camera where it has to be for a picture of `shot`. */
  private moves(shot: Shot, frameRate: number): (index: number) => Promise<void> {
    const start = this.getView();
    if (shot.kind === 'movement') return async () => {};
    if (shot.kind !== 'scenes') {
      const count = framesOfShot(shot, frameRate);
      // The last picture is just before the first, so that the movie can go on from there.
      const at = (index: number) =>
        shot.kind === 'turntable' ? index / count : Math.sin((2 * Math.PI * index) / count);
      return async (index) => this.setView(turned(start, shot.degrees * at(index)), 0);
    }
    const scenes = shot.scenes as readonly SavedScene[];
    const [stay, travel] = [shot.hold * frameRate, shot.seconds * frameRate];
    let shown = -1;
    return async (index) => {
      const from = Math.min(Math.floor(index / (stay + travel)), scenes.length - 1);
      const way = (index - from * (stay + travel) - stay) / travel;
      const next = Math.min(from + (way > 0 ? 1 : 0), scenes.length - 1);
      if (next !== shown) await this.recall(scenes[next]!, 0);
      shown = next;
      const { depth } = this.rig.clipping();
      const [a, b] = [scenes[from]!.camera, scenes[next]!.camera];
      this.setView(between(a, b, eased(Math.max(0, way)), depth), 0);
    };
  }

  appearance(name: string): readonly AppearanceLayer[] {
    const { structure, classes, view } = this.get(name);
    return appearanceOf(structure, classes, view.shown());
  }

  origin(name: string): Origin {
    const { origin, structure } = this.get(name);
    return origin ?? originOf(structure.models[0]!);
  }

  // ── Going back ───────────────────────────────────────────────────────────

  snapshot(): Snapshot {
    const saved: SavedScene = {
      kind: 'snapshot',
      objects: Array.from(this.loaded.values(), (object) => ({
        object: { ...object },
        layers: new Map(object.view.shown()),
        unitCell: object.view.hasUnitCell(),
        colors: saveColors(object.structure.models[0]!),
        labels: saveLabels(object.structure.models[0]!),
      })),
      selections: this.named.save(),
      measurements: this.measured,
      contacts: this.contacts.save(),
      densities: this.maps.save(),
      comparison: this.comparing,
      dashes: this.dashOptions,
      options: this.viewOptions,
      drawing: this.usual,
      camera: this.getView(),
    };
    this.held.add(saved);
    return saved;
  }

  release(snapshot: Snapshot): void {
    if (this.held.delete(snapshot as SavedScene)) void this.sweep();
  }

  async restore(snapshot: Snapshot, { camera }: { camera: boolean }): Promise<void> {
    const saved = snapshot as SavedScene;
    const before = [...this.loaded.values()];
    const next: LoadedObject[] = [];
    for (const one of saved.objects) next.push(await this.revive(one));
    this.loaded.clear();
    for (const object of next) this.loaded.set(object.name, object);
    const kept = new Set(next.flatMap(viewsOf));
    for (const view of before.flatMap(viewsOf)) if (!kept.has(view)) await view.remove();

    this.named.restore(saved.selections);
    this.measured = saved.measurements;
    this.contacts.restore(saved.contacts);
    this.maps.restore(saved.densities);
    this.comparing = saved.comparison;
    this.dashOptions = saved.dashes;
    this.usual = saved.drawing;
    await this.follow(next);
    const now = this.viewOptions;
    const changes = Object.entries(saved.options).filter(
      ([option, value]) => now[option as keyof ViewOptions] !== value,
    );
    if (changes.length > 0) await this.configure(Object.fromEntries(changes));
    if (camera) this.setView(saved.camera);
    await this.sweep();
    await this.settle();
  }

  /** An object as it was, with what is still drawn of it where that shows the same atoms. */
  private async revive(saved: SavedObject): Promise<LoadedObject> {
    const { object } = saved;
    const now = [...this.loaded.values()].find(({ view }) => view === object.view);
    let target: LoadedObject = { ...object };
    if (!now) {
      const { state, assembly, drawing, matrix, assigned, kept, structure } = object;
      const from = structure.models[0]!;
      const drawn = await this.draw(object, {
        state,
        assembly,
        drawing,
        matrix,
        assigned,
        kept: kept && { flags: kept, from, sameCopies: true },
      });
      target = { ...target, ...drawn, parts: partsOf(drawn.structure, drawn.classes) };
    }
    await this.wear(target, saved);
    const { others } = target;
    if (!object.allStates || (now && others === now.others)) return target;
    return { ...target, others: await this.drawOthers({ ...target, others: [] }) };
  }

  /** Make an object look as it did, or as another state or copy of it did, by `matches`. */
  private async wear(
    { structure, view, enabled }: Pick<LoadedObject, 'structure' | 'view' | 'enabled'>,
    { object, layers, colors, labels, unitCell }: SavedObject,
    matches?: Matches,
  ): Promise<void> {
    const model = structure.models[0]!;
    const recolored = restoreColors(model, colors, matches);
    const relabelled = restoreLabels(model, labels, matches);
    await view.setOptions(object.drawing);
    for (const representation of REPRESENTATIONS) {
      let atoms = layers.get(representation);
      if (!atoms && !view.atomsIn(representation)) continue;
      if (atoms && atoms.structure !== structure) {
        const flags = flagsOf(atoms);
        const moved = matches ? carryFlags(flags, matches, structure, true) : flags;
        atoms = flaggedIn(structure, moved);
      }
      await view.setLayer(representation, atoms ?? Atoms.none(structure));
    }
    if (recolored) await view.refreshColors();
    if (relabelled) await view.refreshLabels();
    await view.setUnitCell(unitCell);
    view.setVisible(enabled);
  }

  async recall(snapshot: Snapshot, durationMs = VIEW_CHANGE_MS): Promise<void> {
    const saved = snapshot as SavedScene;
    const found = new Set<string>();
    for (const one of saved.objects) {
      const all = [...this.loaded.values()];
      const { object: then } = one;
      const now =
        all.find(({ id }) => id === then.id) ?? all.find(({ name }) => name === then.name);
      if (!now) continue;
      found.add(now.name);
      const { state, assembly } = then;
      if ((state !== now.state && state <= now.states) || assembly !== now.assembly) {
        await this.redraw(now, { state: Math.min(state, now.states), assembly });
      }
      const object = this.get(now.name);
      const matches = matchAtoms(then.structure.models[0]!, object.structure.models[0]!);
      object.enabled = then.enabled;
      if (matches) {
        object.drawing = then.drawing;
        await this.wear(
          object,
          { ...one, unitCell: one.unitCell && !placeInScene(object) },
          matches,
        );
      }
      for (const { view } of object.others) {
        await view.setOptions(object.drawing);
        view.setVisible(object.enabled);
      }
      if (object.allStates !== then.allStates && object.states > 1) {
        await this.setAllStates(object.name, then.allStates);
      }
    }
    for (const object of this.loaded.values()) {
      if (!found.has(object.name)) this.switchTo(object, false);
    }
    await this.follow([...this.loaded.values()]);
    const shown = new Map(saved.measurements.map(({ name, enabled }) => [name, enabled]));
    this.measured = this.measured.map((one) => ({
      ...one,
      enabled: shown.get(one.name) ?? false,
    }));
    this.maps.recall(saved.densities);
    const { sets, focus } = saved.contacts;
    const lines = new Map(sets.map((set) => [set.name, set]));
    this.contacts.endFocus();
    this.contacts.change(undefined, ({ name, hidden }) => ({
      enabled: lines.get(name)?.enabled ?? false,
      hidden: lines.get(name)?.hidden ?? hidden,
    }));
    if (focus) {
      this.contacts.restore({ sets: this.contacts.save().sets, focus });
      await this.contacts.refresh();
    }
    this.setView(saved.camera, durationMs);
    await this.settle();
  }

  dispose(): void {
    for (const undo of this.teardown) undo();
    this.events.clear();
    this.loaded.clear();
    this.held.clear();
    this.sequenced.clear();
    this.stage.dispose();
    this.plugin.dispose();
  }

  /** Make the structure for a state and assembly of `source`, with nothing shown of it yet. */
  private async draw(source: Source, wanted: Wanted): Promise<Drawn> {
    const { state, assembly, drawing, matrix = null, assigned = false } = wanted;
    const { structure: builder } = this.plugin.builders;
    const model = await builder.createModel(source.trajectory, { modelIndex: state - 1 });
    if (!model.data) throw new Error('The file has no model.');
    linkPolymers(model.data);
    if (PREDICTED.test(source.title)) markPredicted(model.data);
    let cell = await builder.createStructure(
      model,
      assembly === null
        ? { name: 'model', params: {} }
        : { name: 'assembly', params: { id: assembly } },
    );
    let kept: Flags | null = null;
    // Another molecule, as the next state of an SDF file can be, has nothing to leave out.
    const matches =
      wanted.kept && (wanted.kept.matches ?? matchAtoms(wanted.kept.from, model.data));
    if (cell.data && wanted.kept && matches) {
      const { flags, sameCopies } = wanted.kept;
      kept = carryFlags(flags, matches, cell.data, sameCopies);
      cell = await this.plugin.build().to(cell).apply(Remaining, { flags: kept }).commit();
    }
    const place = composed(matrix, source.poses?.get(state));
    if (place && cell.data?.elementCount) {
      cell = await this.plugin.build().to(cell).apply(Moved, { matrix: place }).commit();
    }
    const structure = cell.data;
    if (!structure || structure.elementCount === 0) {
      if (!kept) throw new Error('No atoms in the file.');
      await this.discard(model.ref);
      throw new EngineError('nothing-selected', `Nothing of “${source.name}” is in there.`);
    }
    if (assigned) await this.assignFrom(structure);
    const classes = classifyAtoms(structure);
    const view = new ObjectView(
      this.plugin,
      cell,
      model.ref,
      classes.water,
      drawing,
      finishOf(this.viewOptions),
    );
    if (source.path) {
      const { arriving, leaving } = source.path;
      const share = (state - 1) / (source.states - 1);
      view.setVisitors([
        { atoms: atomsFlagged(structure, arriving), clear: 1 - presenceAt(share) },
        { atoms: atomsFlagged(structure, leaving), clear: 1 - presenceAt(1 - share) },
      ]);
    }
    await view.setLight(this.isLight());
    const summary = summarize(structure, classes, kept === null);
    return { state, assembly, kept, matrix, assigned, structure, classes, summary, view };
  }

  /** Find helices and strands from hydrogen bonds, as the program DSSP does. */
  private async assignFrom(structure: Structure): Promise<void> {
    const task = Task.create('Assign secondary structure', async (runtime) => {
      const context = { runtime, assetManager: this.plugin.managers.asset };
      const params = PD.getDefaultValues(DSSPComputationParams);
      const wanted = { type: { name: 'dssp', params } };
      await SecondaryStructureProvider.attach(context, structure, wanted as never, true);
    });
    await this.plugin.runTask(task);
  }

  /** Swap what is drawn of `object` for another part, state or assembly that looks the same. */
  private async redraw(
    object: LoadedObject,
    change: Partial<
      Pick<Drawn, 'state' | 'assembly' | 'kept' | 'matrix' | 'assigned'> & Pick<Source, 'poses'>
    >,
    /** Where to read it from now on. `parents` says what new atoms look like. */
    from?: { source: Source; matches: Matches; parents: Matches },
  ): Promise<void> {
    const { state, assembly, kept, drawing, matrix, assigned, poses } = { ...object, ...change };
    const source: Source = { ...(from?.source ?? object), poses };
    const old = object.structure.models[0]!;
    const sameCopies = assembly === object.assembly;
    const drawn = await this.draw(source, {
      state,
      assembly,
      drawing,
      matrix,
      assigned,
      kept: kept && {
        flags: kept,
        from: old,
        sameCopies,
        ...(from ? { matches: from.parents } : {}),
      },
    });
    const matches = from?.matches ?? matchAtoms(old, drawn.structure.models[0]!);
    this.measured = measuring.carryGroups(this.measured, object.id, matches);
    this.contacts.carry(object.id, matches, drawn.structure, sameCopies);
    this.comparing = carryComparison(this.comparing, object.id, matches);
    let shown: Shown = new Map();
    if (matches) {
      this.named.carry(object.name, matches, drawn.structure, sameCopies);
      shown = await this.dress(object, object, drawn, matches, from?.parents);
    } else {
      this.named.forget(object.name);
      await this.applyDefaultStyle({ ...object, ...drawn });
    }
    if (object.view.hasUnitCell() && !placeInScene({ matrix, poses, state }))
      await drawn.view.setUnitCell(true);
    if (!object.enabled) drawn.view.setVisible(false);
    const parts = partsOf(drawn.structure, drawn.classes);
    const { data, trajectory } = source;
    const next = { ...object, data, trajectory, poses, ...drawn, shown, parts, others: [] };
    const others = object.allStates ? await this.drawOthers(next) : [];
    this.loaded.set(object.name, { ...next, others });
    this.glides.arrived({ id: object.id, state });
    for (const view of viewsOf(object)) await view.remove();
    await this.contacts.refresh(object.id);
    await this.settle();
  }

  /**
   * Make `to` look like `from`, which is another state, assembly or copy of the same molecule.
   * Returns what is shown of atoms that `to` leaves out as well.
   */
  private async dress(
    { name, states }: Source,
    from: Pick<LoadedObject, 'structure' | 'shown'> & { readonly view: Pick<ObjectView, 'shown'> },
    to: Drawn,
    matches: Matches,
    /** Atoms that are new are drawn like these. */
    parents = matches,
  ): Promise<Shown> {
    const [old, model] = [from.structure.models[0]!, to.structure.models[0]!];
    const shown = carryShown(shownIn(from.structure, from.view.shown(), from.shown), parents);
    carryColors(old, model, parents);
    carryLabels(old, model, matches);
    for (const { paint, atoms } of paintsIn(to.structure)) {
      if (!followsState(paint.coloring)) continue;
      await this.paint(paint.coloring, [{ object: { ...to, name, states }, atoms }], paint.range);
    }
    for (const representation of REPRESENTATIONS) {
      const flags = shown.get(representation);
      if (!flags && !to.view.atomsIn(representation)) continue;
      const atoms = flags ? atomsFlagged(to.structure, flags) : Atoms.none(to.structure);
      await to.view.setLayer(representation, atoms);
    }
    return shown;
  }

  private async discard(ref: string): Promise<void> {
    await this.plugin.build().delete(ref).commit();
  }

  /** Cartoon for polymers, sticks for ligands, spheres for ions; waters stay hidden (E1-S5). */
  private async applyDefaultStyle(object: Source & Drawn): Promise<void> {
    const { classes, view } = object;
    const { palette } = this.options;
    const paint = (coloring: Coloring, atoms: Atoms) => this.paint(coloring, [{ object, atoms }]);
    await paint({ kind: 'chain' }, classes.polymer);
    await paint({ kind: 'element', keepCarbons: true }, classes.polymer);
    const carbon = palette.ligandCarbon;
    await paint({ kind: 'element', keepCarbons: false, carbon }, classes.ligand);
    for (const atoms of [classes.ion, classes.water]) {
      await paint({ kind: 'element', keepCarbons: false }, atoms);
    }
    await view.setLayer('cartoon', classes.polymer);
    await view.setLayer('sticks', classes.ligand);
    await view.setLayer('spheres', classes.ion);
  }

  private get(name: string): LoadedObject {
    const wanted = name.toLowerCase();
    for (const object of this.loaded.values()) {
      if (object.name.toLowerCase() === wanted) return object;
    }
    throw new EngineError('unknown-object', `There is no object called “${name}”.`);
  }

  private match(selection: string): Match[] {
    const objects = [...this.loaded.values()];
    const selectable = objects.map(({ name, structure, enabled, states, group, view }) => ({
      name,
      group,
      structure,
      enabled,
      states,
      shown: () => view.visible(),
    }));
    try {
      return select(selection, selectable, this.named)
        .map((atoms, i) => ({ object: objects[i]!, atoms }))
        .filter(({ atoms }) => !Atoms.isEmpty(atoms));
    } catch (cause) {
      if (!(cause instanceof SelectionError)) throw cause;
      throw new EngineError('bad-selection', cause.message, { cause });
    }
  }

  private matchSome(selection: string): Match[] {
    if (this.loaded.size === 0) {
      throw new EngineError('nothing-selected', 'Load a structure first.');
    }
    const matches = this.match(selection);
    if (matches.length === 0) {
      const text = selection.trim() || 'all';
      throw new EngineError('nothing-selected', `No atoms match “${text}”.`);
    }
    return matches;
  }

  // ── The pointer ──────────────────────────────────────────────────────────

  /** What was hit: one atom, or a whole residue on a cartoon. */
  private atomsAt(loci: Loci): { object: LoadedObject; atoms: Atoms } | null {
    const atoms = Bond.isLoci(loci)
      ? Bond.toFirstStructureElementLoci(loci)
      : StructureElement.Loci.is(loci)
        ? loci
        : null;
    if (!atoms || Atoms.isEmpty(atoms)) return null;
    for (const object of this.loaded.values()) {
      if (object.structure.root === atoms.structure.root) {
        // Each representation has a structure of its own, with only the atoms that it draws.
        return { object, atoms: Atoms.remap(atoms, object.structure) };
      }
      const other = object.others.find(({ structure }) => structure.root === atoms.structure.root);
      if (other) {
        const flags = new Uint8Array(object.structure.models[0]!.atomicHierarchy.atoms._rowCount);
        Atoms.forEachLocation(atoms, ({ element }) => {
          const match = other.matches[element]!;
          if (match >= 0) flags[match] = 1;
        });
        const same = atomsFlagged(object.structure, flags);
        return Atoms.isEmpty(same) ? null : { object, atoms: same };
      }
    }
    return null;
  }

  private describe({ object, atoms }: Match): AtomInfo | null {
    return describeAtom(object.name, object.state - 1, atoms);
  }

  /** Light up what a click would pick. */
  private highlight(found: Match | null): void {
    const before = this.highlighted;
    // Large molecules take a while to trace, and the pointer often stays on the same one.
    if (found && before && Atoms.isSubset(before.atoms, found.atoms)) {
      const { granularity } = this.viewOptions;
      if (granularity !== 'atom' && granularity !== 'residue' && !this.marked) return;
    }
    // Measurements are between atoms, whatever else a click picks.
    const atoms = found && (this.marked ? found.atoms : this.extend(found));
    this.lightUp(atoms && { object: found.object, atoms });
  }

  private lightUp(found: Match | null): void {
    const canvas = this.canvas();
    for (const loci of this.highlighted?.everywhere ?? []) {
      canvas.mark({ loci }, MarkerAction.RemoveHighlight);
    }
    this.highlighted = found && {
      atoms: found.atoms,
      everywhere: everywhere(found.object, found.atoms),
    };
    for (const loci of this.highlighted?.everywhere ?? []) {
      canvas.mark({ loci }, MarkerAction.Highlight);
    }
  }

  private extend(found: Match): Atoms {
    const { granularity } = this.viewOptions;
    if (granularity !== 'molecule') return extendTo(granularity, found.atoms);
    const info = this.describe(found);
    if (!info) return found.atoms;
    return this.match(expressionFor(info, granularity))[0]?.atoms ?? found.atoms;
  }

  private hover(loci: Loci): void {
    const found = this.atomsAt(loci);
    // The pointer has left for something else on the page, which has its own say.
    if (!found && this.pointing) return;
    this.pointing = false;
    this.events.emit('hover', found && this.describe(found));
    this.highlight(found);
  }

  private async click(event: ClickEvent, host: HTMLElement): Promise<void> {
    const time = performance.now();
    let { loci } = event.current;
    if (isEmptyLoci(loci) && event.page) loci = await this.stage.lookAgain(event.page);
    const found = this.atomsAt(loci);
    // The axes and the unit cell can be hit as well, and mean nothing.
    if (!found && !isEmptyLoci(loci)) return;
    const atom = found && this.describe(found);
    const selected = found !== null && this.named.isActive(found.object.name, found.atoms);
    const pick = toPick(event, this.lastClick, host.getBoundingClientRect(), time);
    this.lastClick = pick.double ? null : event;
    this.events.emit('pick', { ...pick, atom, selected });
  }

  private canvas(): StageCanvas {
    return this.stage.canvas;
  }

  /** What is there or can be seen has changed. */
  private async changed(): Promise<void> {
    if (this.viewOptions.lens) this.focusLens();
    await this.drawLamps();
    await this.moveAll();
    await this.drawField();
    await this.drawHollows();
    this.announce();
  }

  private announce(): void {
    for (const name of this.sequenced.keys()) {
      if (!this.loaded.has(name)) this.sequenced.delete(name);
    }
    this.events.emit('objects', this.objects());
    this.events.emit('measurements', this.measurements());
    this.events.emit('interactions', this.interactions());
    this.events.emit('densities', this.densities());
    this.events.emit('focus', this.focused());
    this.events.emit('comparison', this.comparison());
    this.selectionsChanged();
  }
}

/** Whether lines that were found for `a` are right for `b` too. */
function isSameField(
  a: { readonly structures: readonly Structure[]; readonly near: readonly Atoms[] | null },
  b: typeof a,
): boolean {
  if (a.structures.length !== b.structures.length || a.near?.length !== b.near?.length)
    return false;
  return (
    a.structures.every((structure, i) => structure === b.structures[i]) &&
    (a.near ?? []).every((atoms, i) => Atoms.areEqual(atoms, b.near![i]!))
  );
}

/** Work out the potential around `structure`, for its own atoms. */
async function addPotentials(all: Map<Model, Float32Array>, structure: Structure): Promise<void> {
  const { job, wanted } = describeCharges(structure);
  const found = await compute('potential', job);
  wanted.forEach(({ model, atom }, i) => {
    let table = all.get(model);
    if (!table) {
      table = new Float32Array(model.atomicHierarchy.atoms._rowCount).fill(NaN);
      all.set(model, table);
    }
    table[atom] = found[i]!;
  });
}

/** All but the waters: they are hidden at first, and some lie far from everything else. */
function mainParts(objects: readonly LoadedObject[]): Atoms[] {
  const drawn = objects.flatMap((object) => [object, ...object.others]);
  return drawn.flatMap(({ classes: { polymer, ligand, ion, water } }) => {
    const parts = [polymer, ligand, ion].filter((atoms) => !Atoms.isEmpty(atoms));
    return parts.length > 0 ? parts : [water];
  });
}

function triple(v: ArrayLike<number>): readonly [number, number, number] {
  return [v[0]!, v[1]!, v[2]!];
}

function viewsOf({ view, others }: LoadedObject): ObjectView[] {
  return [view, ...others.map((other) => other.view)];
}

function legendsFor(objects: readonly LoadedObject[], light: boolean): Legend[] {
  const drawn = objects.flatMap(viewsOf).flatMap((view) => view.shown());
  return legendsOf(
    drawn.filter(([representation]) => representation !== 'labels').map(([, atoms]) => atoms),
    light,
  );
}

/** `atoms` of an object, and the same ones in its other states that are drawn. */
function everywhere(object: LoadedObject, atoms: Atoms): Atoms[] {
  if (object.others.length === 0) return [atoms];
  const flags = flagsOf(atoms);
  return [
    atoms,
    ...object.others.map(({ structure, matches }) =>
      flaggedIn(structure, carryFlags(flags, matches, structure, true)),
    ),
  ];
}

/** How the state that is drawn lies compared to the file, or null if it is as in it. */
const placeInScene = ({
  matrix,
  poses,
  state,
}: Pick<Drawn, 'matrix' | 'state'> & Pick<Source, 'poses'>) => composed(matrix, poses?.get(state));

/** The same for an object that has only that state, as its first. */
function onlyPose(poses: Poses | undefined, state: number): Poses | undefined {
  const pose = poses?.get(state);
  return pose && new Map([[1, pose]]);
}

/** Moving an object can't change how its own parts lie. */
function checkApart(moving: Match, still: Match): void {
  if (moving.object !== still.object) return;
  throw new EngineError(
    'cannot-align',
    `Both are parts of “${still.object.name}”. Make one an object of its own first, with create.`,
  );
}

/** Atoms by their numbers in the model. */
function numbersOf(atoms: Atoms): number[] {
  const numbers: number[] = [];
  Atoms.forEachLocation(atoms, ({ element }) => void numbers.push(element));
  return numbers;
}

function checkState({ name, states }: Source, state: number): void {
  if (Number.isInteger(state) && state >= 1 && state <= states) return;
  const has = states === 1 ? 'only one state' : `states 1 to ${states}`;
  throw new EngineError('unknown-state', `“${name}” has ${has}.`);
}

/** The size of a picture. With only one side given, it has the shape of the view. */
function framesOfShot(shot: Shot, frameRate: number): number {
  const seconds =
    shot.kind === 'scenes'
      ? shot.scenes.length * shot.hold + (shot.scenes.length - 1) * shot.seconds
      : shot.seconds;
  return Math.max(1, Math.round(seconds * frameRate));
}

function sizeOf(
  view: Size,
  width: number | undefined,
  height: number | undefined,
): { width: number; height: number } {
  const shape = view.width / view.height;
  const size = {
    width: Math.round(width ?? (height === undefined ? view.width : height * shape)),
    height: Math.round(height ?? (width === undefined ? view.height : width / shape)),
  };
  if (Math.max(size.width, size.height) <= LARGEST_PICTURE) return size;
  throw new EngineError(
    'drawing-failed',
    `Pictures can be at most ${LARGEST_PICTURE} pixels wide or high.`,
  );
}

const unitIndexOf = (unit: Unit, atom: ElementIndex) =>
  SortedArray.indexOf(unit.elements, atom) as StructureElement.UnitIndex;

const isCalled = (one: { readonly name: string }, name: string) =>
  one.name.toLowerCase() === name.toLowerCase();

const noMeasurement = (name: string) =>
  new EngineError('unknown-object', `There is no measurement called “${name}”.`);

const noDensity = (name: string) =>
  new EngineError('unknown-object', `There is no density map called “${name}”.`);

const noInteractions = (name: string) =>
  new EngineError('unknown-object', `There are no interactions called “${name}”.`);

type NameKind = 'object' | 'group' | 'selection' | 'measurement' | 'interactions' | 'density map';

/** What selects a residue, as the panels write it. */
const selectionOfResidue = (ref: ResidueRef): string =>
  expressionFor({ ...ref, atomName: '' }, 'residue');

/** The same interaction, whatever model it was found in. */
function isSameInteraction(one: Interaction, other: Interaction): boolean {
  const same = (a: InteractionEnd, b: InteractionEnd) =>
    a.chain === b.chain && a.residueNumber === b.residueNumber && a.copy === b.copy;
  return (
    one.kind === other.kind &&
    ((same(one.from, other.from) && same(one.to, other.to)) ||
      (same(one.from, other.to) && same(one.to, other.from)))
  );
}

/** Residues and ligands that a residue is bonded to, besides its neighbours in the chain. */
function linksOf({ structure, unit, atoms, residue }: ResidueAtoms, object: string): ResidueRef[] {
  const found = new Map<string, ResidueRef>();
  const add = (other: Unit.Atomic, element: ElementIndex) => {
    const index = other.model.atomicHierarchy.residueAtomSegments.index[element]!;
    if (other === unit && Math.abs(index - residue) <= 1) return;
    found.set(`${other.id}/${index}`, refOf(object, structure, other, element));
  };
  for (const atom of atoms) {
    const index = SortedArray.indexOf(unit.elements, atom);
    if (index < 0) continue;
    const { offset, b, edgeProps } = unit.bonds;
    for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
      if (BondType.isCovalent(edgeProps.flags[edge]!)) add(unit, unit.elements[b[edge]!]!);
    }
    for (const edge of structure.interUnitBonds.getEdgeIndices(index as never, unit.id)) {
      const bond = structure.interUnitBonds.edges[edge]!;
      const other = structure.unitMap.get(bond.unitB);
      if (!BondType.isCovalent(bond.props.flag) || !other || !Unit.isAtomic(other)) continue;
      add(other, other.elements[bond.indexB]!);
    }
  }
  return [...found.values()];
}

function taken(name: string, kind: NameKind): EngineError {
  const article = kind === 'object' ? 'an' : 'a';
  if (kind === 'interactions') {
    return new EngineError('bad-name', `Some interactions are called “${name}” already.`);
  }
  return new EngineError('bad-name', `“${name}” is already the name of ${article} ${kind}.`);
}
