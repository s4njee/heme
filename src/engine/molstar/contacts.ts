import type { Model, Structure } from 'molstar/lib/mol-model/structure';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import { expressionFor } from '../../selection/pick';
import {
  type ContactKind,
  EngineError,
  type FocusSummary,
  type FocusTarget,
  type Interaction,
  type InteractionKind,
  type LigandDiagram,
} from '../types';
import type { AreaJob } from './structure/area';
import { Atoms } from './structure/atoms';
import { atomsFlaggedIn, type Matches } from './structure/carry-over';
import {
  checkLigand,
  diagramOf,
  type Focus,
  interfaceOf,
  moleculeIn,
  pocketOf,
} from './structure/focus';
import {
  carrySide,
  findIn,
  type InteractionSet,
  isAbout,
  listOf,
  placesIn,
  type Side,
  sideOf,
} from './structure/interaction-sets';
import { prepareContacts } from './structure/interactions';
import { locateIn, type Place } from './structure/measurements';
import { type NamedPlace, residuesIn } from './structure/residue-list';

/** What this needs to know about each object. */
interface Subject {
  readonly id: number;
  readonly name: string;
  readonly enabled: boolean;
  readonly structure: Structure;
  readonly classes: { readonly polymer: Atoms; readonly water: Atoms };
}

export interface SavedContacts {
  readonly sets: readonly InteractionSet[];
  readonly focus: Focus | null;
}

interface Tools {
  objects(): readonly Subject[];
  run<T>(name: string, work: (ctx: RuntimeContext) => Promise<T>): Promise<T>;
  areas(job: AreaJob): Promise<ArrayLike<number>>;
}

/** More would only be a tangle. */
const MOST = 20_000;

/** The interactions that were found, and what is in focus. */
export class Contacts {
  private sets: readonly InteractionSet[] = [];
  private focused: Focus | null = null;

  constructor(private readonly tools: Tools) {}

  save(): SavedContacts {
    return { sets: this.sets, focus: this.focused };
  }

  restore({ sets, focus }: SavedContacts): void {
    this.sets = sets;
    this.focused = focus;
  }

  /** Those of the focus come last. */
  all(): readonly InteractionSet[] {
    return this.focused ? [...this.sets, this.focused.set] : this.sets;
  }

  called(name: string): InteractionSet | undefined {
    const wanted = name.toLowerCase();
    return this.all().find((one) => one.name.toLowerCase() === wanted);
  }

  async find(
    name: string,
    places: readonly [readonly Place[]] | readonly [readonly Place[], readonly Place[]],
    kinds: readonly InteractionKind[],
  ): Promise<void> {
    const sides = places.map(sideOf) as [Side] | [Side, Side];
    const before = this.called(name);
    const set: InteractionSet = {
      name: before?.name ?? name,
      enabled: true,
      kinds,
      hidden: new Set(),
      sides,
      found: await this.search({ sides, kinds }),
    };
    if (set.found.length === 0) {
      throw new EngineError(
        'cannot-analyse',
        places.length === 1
          ? 'There are no hydrogen bonds within the backbone there.'
          : 'There are no such interactions there.',
      );
    }
    if (before && before === this.focused?.set) this.focused = null;
    this.sets = [...this.sets.filter((one) => one !== before), set];
  }

  private async search(
    set: Pick<InteractionSet, 'sides' | 'kinds'>,
  ): Promise<InteractionSet['found']> {
    const structures = this.structures();
    const models = new Set<Model>();
    for (const side of set.sides) {
      for (const { atoms } of placesIn(side, structures)) models.add(atoms.structure.models[0]!);
    }
    if (set.sides.length === 2) {
      for (const model of models) {
        await this.tools.run('Find what can interact', (ctx) => prepareContacts(ctx, model));
      }
    }
    const found = findIn(set, structures);
    if (found.length <= MOST) return found;
    throw new EngineError(
      'cannot-analyse',
      `That is ${found.length.toLocaleString('en-US')} interactions, too many to draw. Select fewer atoms.`,
    );
  }

  /** Change those called `name`, or all. */
  change(name: string | undefined, change: (set: InteractionSet) => Partial<InteractionSet>): void {
    const wanted = name && this.called(name);
    const next = (set: InteractionSet) =>
      wanted === undefined || set === wanted ? { ...set, ...change(set) } : set;
    this.sets = this.sets.map(next);
    if (this.focused) this.focused = { ...this.focused, set: next(this.focused.set) };
  }

  remove(name: string): void {
    const wanted = this.called(name);
    this.sets = this.sets.filter((one) => one !== wanted);
    if (this.focused?.set === wanted) this.focused = null;
  }

  /** An object shows another structure, or is gone if there are no `matches`. */
  carry(object: number, matches: Matches | null, to: Structure | null, sameCopies = false): void {
    const next = (set: InteractionSet): InteractionSet => {
      if (!isAbout(set, object)) return set;
      const sides = set.sides.map((side) => carrySide(side, object, matches, to, sameCopies));
      const found = set.found.filter(
        ({ ends }) => !ends.some((corner) => corner.some((spot) => spot.object === object)),
      );
      return { ...set, sides: sides as [Side], found };
    };
    this.sets = this.sets.map(next).filter(({ sides }) => sides.every((side) => side.size > 0));
    if (!this.focused) return;
    const set = next(this.focused.set);
    const { kind } = this.focused;
    const needed = kind === 'ligand' ? set.sides.slice(0, 1) : set.sides;
    this.focused = needed.every((side) => side.size > 0) ? { ...this.focused, set } : null;
  }

  /** Look again at all that has to do with an object, or at everything. */
  async refresh(object?: number): Promise<void> {
    const concerns = (set: InteractionSet) => object === undefined || isAbout(set, object);
    const sets: InteractionSet[] = [];
    for (const set of this.sets) {
      sets.push(concerns(set) ? { ...set, found: await this.search(set) } : set);
    }
    this.sets = sets;
    const { focused } = this;
    if (focused && concerns(focused.set)) this.focused = await this.lookAround(focused);
  }

  // ── The focus ────────────────────────────────────────────────────────────

  async focus(
    target: FocusTarget,
    find: (selection: string) => readonly NamedPlace[],
    /** For the interactions, if nothing else has it. */
    name: string,
    kinds: readonly ContactKind[],
  ): Promise<void> {
    const start =
      target.kind === 'ligand'
        ? await this.startLigand(target.selection, find(target.selection))
        : this.startInterface(target.selections, target.selections.map(find));
    const { sides, ...rest } = start;
    const set: InteractionSet = {
      name: this.focused?.set.name ?? name,
      enabled: true,
      kinds,
      hidden: this.focused?.set.hidden ?? new Set(),
      sides,
      found: [],
    };
    const next = await this.lookAround({ ...rest, set, residues: [], buried: null });
    if (next?.kind === 'interface' && next.residues.length === 0) {
      throw new EngineError('cannot-analyse', 'These two don’t touch each other.');
    }
    this.focused = next;
  }

  endFocus(): boolean {
    const had = this.focused !== null;
    this.focused = null;
    return had;
  }

  private async startLigand(selection: string, places: readonly NamedPlace[]) {
    const [first, ...more] = places.map((place) => ({
      ...place,
      atoms: Atoms.extendToWholeResidues(place.atoms),
    }));
    if (more.length > 0) {
      throw new EngineError(
        'several-objects',
        'That selects atoms of several objects. Choose a ligand in one of them.',
      );
    }
    const place = first!;
    const model = place.atoms.structure.models[0]!;
    await this.tools.run('Find what can interact', (ctx) => prepareContacts(ctx, model));
    checkLigand(moleculeIn(place), selection.trim() || 'all');
    const residues = residuesIn([place]).map(({ ref }) => ref);
    const [{ chain }] = residues as [(typeof residues)[number]];
    const title = residues.map(
      ({ residueName, residueNumber }) => `${residueName} ${residueNumber}`,
    );
    const around = this.tools
      .objects()
      .filter(({ id, enabled }) => enabled || id === place.object)
      .map(({ id, structure }) => ({
        object: id,
        atoms:
          id === place.object
            ? Atoms.subtract(Atoms.all(structure), place.atoms)
            : Atoms.all(structure),
      }));
    return {
      kind: 'ligand' as const,
      titles: [
        `${title.length > 3 ? `${title[0]} to ${title.at(-1)}` : title.join(', ')}, chain ${chain}`,
      ],
      selections: [
        residues.map((ref) => expressionFor({ ...ref, atomName: '' }, 'residue')).join(' or '),
      ],
      sides: [sideOf([place]), sideOf(around)] as [Side, Side],
    };
  }

  private startInterface(selections: readonly string[], found: readonly (readonly NamedPlace[])[]) {
    const objects = new Map(this.tools.objects().map((object) => [object.id, object]));
    const [one, other] = found.map((places) =>
      places
        .map((place) => ({
          ...place,
          atoms: Atoms.subtract(place.atoms, objects.get(place.object)!.classes.water),
        }))
        .filter(({ atoms }) => !Atoms.isEmpty(atoms)),
    ) as [NamedPlace[], NamedPlace[]];
    const empty = [one, other].findIndex((places) => places.length === 0);
    if (empty >= 0) {
      throw new EngineError(
        'cannot-analyse',
        `“${selections[empty]!.trim() || 'all'}” is only water, which is left out here.`,
      );
    }
    const overlap = one.some(({ object, atoms }) =>
      other.some((place) => place.object === object && Atoms.areIntersecting(place.atoms, atoms)),
    );
    if (overlap) {
      throw new EngineError(
        'cannot-analyse',
        'Both selections have some of the same atoms. An interface is between two different parts.',
      );
    }
    return {
      kind: 'interface' as const,
      titles: [one, other].map((places, i) => this.titleOf(places) ?? selections[i]!.trim()),
      selections: selections.map((text) => text.trim() || 'all'),
      sides: [sideOf(one), sideOf(other)] as [Side, Side],
    };
  }

  /** “Chain A”, if a selection is exactly that. */
  private titleOf(places: readonly NamedPlace[]): string | null {
    const [place, ...more] = places;
    if (!place || more.length > 0) return null;
    const { polymer } = this.tools.objects().find(({ id }) => id === place.object)!.classes;
    const chains = new Set<string>();
    const wanted = Atoms.intersect(place.atoms, polymer);
    for (const { ref } of residuesIn([{ ...place, atoms: wanted }])) {
      chains.add(ref.copy === null ? ref.chain : `${ref.chain} of copy ${ref.copy}`);
    }
    const inThem = residuesIn([{ ...place, atoms: polymer }]).filter(({ ref }) =>
      chains.has(ref.copy === null ? ref.chain : `${ref.chain} of copy ${ref.copy}`),
    );
    const atoms = inThem.reduce((sum, residue) => sum + residue.atoms.length, 0);
    if (chains.size === 0 || atoms !== Atoms.size(wanted)) return null;
    return `Chain${chains.size === 1 ? '' : 's'} ${[...chains].join(', ')}`;
  }

  /** The same focus with what is there now, or null if it is about nothing any more. */
  private async lookAround(focus: Focus): Promise<Focus | null> {
    const [one, other] = focus.set.sides.map((side) => this.named(side)) as [
      NamedPlace[],
      NamedPlace[],
    ];
    if (one.length === 0 || (focus.kind === 'interface' && other.length === 0)) return null;
    const set = { ...focus.set, found: await this.search(focus.set) };
    const locate = locateIn(this.structures());
    if (focus.kind === 'ligand') {
      return { ...focus, set, residues: pocketOf(one, other, set.found, locate) };
    }
    const across = await interfaceOf([one, other], set.found, locate, (job) =>
      this.tools.areas(job),
    );
    return { ...focus, set, ...across };
  }

  focusSummary(): FocusSummary | null {
    if (!this.focused) return null;
    const { kind, titles, selections, residues, buried, set } = this.focused;
    const names = new Map(this.tools.objects().map(({ id, name }) => [String(id), name]));
    return {
      kind,
      titles,
      selections,
      buried,
      // The object could have another name by now.
      residues: residues.map(({ key, ...residue }) => ({
        ...residue,
        object: names.get(key.split('/')[0]!) ?? residue.object,
      })),
      interactions: this.list([set]),
    };
  }

  /** What to draw brightly of each object, or null if there is no focus. */
  spotlight(): ReadonlyMap<number, Atoms> | null {
    if (!this.focused) return null;
    const { kind, set, residues } = this.focused;
    const wanted = new Set(residues.map(({ key }) => key));
    const structures = this.structures();
    const bright = new Map<number, Atoms>();
    const add = (object: number, atoms: Atoms) => {
      const before = bright.get(object);
      bright.set(object, before ? Atoms.union(before, atoms) : atoms);
    };
    set.sides.forEach((side, i) => {
      for (const place of placesIn(side, structures)) {
        if (kind === 'ligand' && i === 0) add(place.object, place.atoms);
        else add(place.object, only(place, wanted));
      }
    });
    return bright;
  }

  diagram(): LigandDiagram | null {
    const { focused } = this;
    if (focused?.kind !== 'ligand') return null;
    const [place] = this.named(focused.set.sides[0]);
    if (!place) return null;
    const locate = locateIn(this.structures());
    const objects = new Map(this.tools.objects().map((object) => [object.id, object]));
    return diagramOf(
      focused,
      moleculeIn(place),
      locate,
      (found) => listOf({ name: '', found: [found] }, locate, objects)[0]?.distance ?? null,
    );
  }

  list(sets: readonly InteractionSet[] = this.all()): Interaction[] {
    const locate = locateIn(this.structures());
    const objects = new Map(this.tools.objects().map((object) => [object.id, object]));
    return sets.flatMap((set) => listOf(set, locate, objects));
  }

  private named(side: Side): NamedPlace[] {
    const names = new Map(this.tools.objects().map(({ id, name }) => [id, name]));
    return placesIn(side, this.structures()).map((place) => ({
      ...place,
      name: names.get(place.object)!,
    }));
  }

  private structures(): ReadonlyMap<number, Structure> {
    return new Map(this.tools.objects().map(({ id, structure }) => [id, structure]));
  }
}

/** The atoms of the residues with these keys. */
function only({ object, atoms }: Place, keys: ReadonlySet<string>): Atoms {
  const flags = new Map<number, Uint8Array>();
  for (const { key, unit, atoms: own } of residuesIn([{ object, name: '', atoms }])) {
    if (!keys.has(key)) continue;
    let wanted = flags.get(unit.id);
    if (!wanted) {
      wanted = new Uint8Array(unit.model.atomicHierarchy.atoms._rowCount);
      flags.set(unit.id, wanted);
    }
    for (const atom of own) wanted[atom] = 1;
  }
  return atomsFlaggedIn(atoms.structure, ({ id }) => flags.get(id));
}
