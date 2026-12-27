import { Bond, type ElementIndex, StructureElement, Unit } from 'molstar/lib/mol-model/structure';
import type { ColorTheme, LocationColor } from 'molstar/lib/mol-theme/color';
import type { ThemeDataContext } from 'molstar/lib/mol-theme/theme';
import { Color } from 'molstar/lib/mol-util/color';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { colorOf, hasCopyColors } from '../structure/colors';

const Unknown = Color(0xcccccc);

const Params = {
  /** Goes up whenever atom colours change, which tells Mol* to re-read them. */
  version: PD.Numeric(0),
  /**
   * Give each residue one colour, that of a carbon. Cartoons need it: along DNA they pass through
   * oxygen or phosphorus atoms, whose own colours would hide the chain's.
   */
  byResidue: PD.Boolean(false),
  /** Use the colours for light backgrounds. */
  light: PD.Boolean(false),
};
type Params = typeof Params;

function AtomColorTheme(ctx: ThemeDataContext, props: PD.Values<Params>): ColorTheme<Params> {
  const color: LocationColor = (location) => {
    if (StructureElement.Location.is(location)) {
      const { unit, element } = location;
      if (!Unit.isAtomic(unit)) return Unknown;
      const atom = props.byResidue ? carbonNear(unit, element) : element;
      return Color(colorOf(unit.model, atom, props.light, unit.conformation.operator.name));
    }
    if (Bond.isLocation(location) && Unit.isAtomic(location.aUnit)) {
      const { aUnit } = location;
      const element = aUnit.elements[location.aIndex]!;
      return Color(colorOf(aUnit.model, element, props.light, aUnit.conformation.operator.name));
    }
    return Unknown;
  };
  // Mol* draws the copies in an assembly from one geometry, and usually with one set of colours.
  const granularity = ctx.structure?.models.some(hasCopyColors) ? 'groupInstance' : 'group';
  return { factory: AtomColorTheme, granularity, color, props };
}

/** The residue's alpha carbon or, in a nucleotide, C4'. */
function carbonNear({ model, residueIndex }: Unit.Atomic, element: ElementIndex): ElementIndex {
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const residue = residueIndex[element]!;
  for (let i = residueAtomSegments.offsets[residue]!; residueIndex[i] === residue; i++) {
    const name = atoms.label_atom_id.value(i);
    if (name === 'CA' || name === "C4'") return i;
  }
  return element;
}

export const AtomColorThemeProvider: ColorTheme.Provider<Params, 'heme-atom-color'> = {
  name: 'heme-atom-color',
  label: 'Atom colour',
  category: 'Heme',
  factory: AtomColorTheme,
  getParams: () => Params,
  defaultValues: PD.getDefaultValues(Params),
  isApplicable: (ctx) => !!ctx.structure,
};
