/** What a selection expression means, free of its spelling. Produced by the parser. */
export type Selection =
  | { readonly kind: 'class'; readonly name: ClassName }
  | {
      readonly kind: 'match';
      readonly property: Property;
      readonly patterns: readonly Pattern[];
    }
  | {
      readonly kind: 'compare';
      readonly quantity: Quantity;
      readonly operator: Comparison;
      readonly value: number;
    }
  | { readonly kind: 'object'; readonly names: readonly string[] }
  /** Every atom of the objects that have this many states. */
  | { readonly kind: 'state'; readonly state: number }
  | { readonly kind: 'not'; readonly of: Selection }
  | {
      readonly kind: 'and' | 'or' | 'except';
      readonly left: Selection;
      readonly right: Selection;
    }
  /** `within` keeps atoms of `of` near `target`; `near_to` also leaves out `target` itself. */
  | {
      readonly kind: 'within' | 'near_to' | 'beyond';
      readonly of: Selection;
      readonly distance: number;
      readonly target: Selection;
    }
  /** `around` leaves out `of` itself, `expand` keeps it. */
  | { readonly kind: 'around' | 'expand'; readonly of: Selection; readonly distance: number }
  | { readonly kind: 'extend'; readonly of: Selection; readonly bonds: number }
  | { readonly kind: 'complete'; readonly level: Level; readonly of: Selection }
  /** `neighbor` leaves out `of` itself, `bound_to` can include it. */
  | { readonly kind: 'neighbor' | 'bound_to'; readonly of: Selection };

export type ClassName =
  | 'all'
  | 'none'
  | 'polymer'
  | 'polymer.protein'
  | 'polymer.nucleic'
  | 'organic'
  | 'inorganic'
  | 'solvent'
  | 'hetatm'
  | 'hydrogens'
  | 'metals'
  | 'backbone'
  | 'sidechain'
  | 'visible'
  | 'enabled';

export type Property =
  'chain' | 'segi' | 'resi' | 'resn' | 'name' | 'elem' | 'alt' | 'ss' | 'id' | 'index' | 'copy';

export type Quantity = 'b' | 'q' | 'x' | 'y' | 'z';
export type Comparison = '<' | '<=' | '=' | '>=' | '>';
export type Level = 'residue' | 'ring' | 'chain' | 'segment' | 'molecule' | 'object';

export type Pattern =
  | { readonly kind: 'text'; readonly text: string }
  /** `*` stands for any characters. */
  | { readonly kind: 'wildcard'; readonly text: string }
  /** Both ends are included; a missing one leaves that side open. */
  | { readonly kind: 'numbers'; readonly from?: number; readonly to?: number }
  | { readonly kind: 'letters'; readonly from?: string; readonly to?: string };
