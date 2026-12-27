import type { ClassName, Level, Property, Quantity } from './ast';

export type Keyword =
  | { readonly role: 'class'; readonly name: ClassName }
  | { readonly role: 'property'; readonly name: Property }
  | { readonly role: 'quantity'; readonly name: Quantity }
  | { readonly role: 'object' }
  | { readonly role: 'state' }
  | { readonly role: 'join'; readonly name: 'and' | 'or' | 'except' }
  | { readonly role: 'near'; readonly name: 'within' | 'near_to' | 'beyond' }
  | { readonly role: 'grow'; readonly name: 'around' | 'expand' | 'extend' }
  | { readonly role: 'not' }
  | { readonly role: 'bonded'; readonly name: 'neighbor' | 'bound_to' }
  | { readonly role: 'complete'; readonly level: Level };

/** Every spelling PyMOL accepts for the keywords Heme supports, apart from deprecated ones. */
const SPELLINGS: readonly (readonly [spellings: string, keyword: Keyword])[] = [
  ['all *', { role: 'class', name: 'all' }],
  ['none', { role: 'class', name: 'none' }],
  ['polymer pol.', { role: 'class', name: 'polymer' }],
  ['polymer.protein', { role: 'class', name: 'polymer.protein' }],
  ['polymer.nucleic', { role: 'class', name: 'polymer.nucleic' }],
  ['organic org.', { role: 'class', name: 'organic' }],
  ['inorganic ino.', { role: 'class', name: 'inorganic' }],
  ['solvent sol.', { role: 'class', name: 'solvent' }],
  ['hetatm het', { role: 'class', name: 'hetatm' }],
  ['hydrogens hydro h.', { role: 'class', name: 'hydrogens' }],
  ['metals', { role: 'class', name: 'metals' }],
  ['backbone bb.', { role: 'class', name: 'backbone' }],
  ['sidechain sc.', { role: 'class', name: 'sidechain' }],
  ['visible v.', { role: 'class', name: 'visible' }],
  ['enabled', { role: 'class', name: 'enabled' }],

  ['chain c.', { role: 'property', name: 'chain' }],
  ['segi segid segment s.', { role: 'property', name: 'segi' }],
  ['resi resid residue i.', { role: 'property', name: 'resi' }],
  ['resn resname r.', { role: 'property', name: 'resn' }],
  ['name n.', { role: 'property', name: 'name' }],
  ['elem element symbol e.', { role: 'property', name: 'elem' }],
  ['alt altloc', { role: 'property', name: 'alt' }],
  ['ss', { role: 'property', name: 'ss' }],
  ['id', { role: 'property', name: 'id' }],
  ['index idx.', { role: 'property', name: 'index' }],
  ['copy', { role: 'property', name: 'copy' }],

  ['b', { role: 'quantity', name: 'b' }],
  ['q', { role: 'quantity', name: 'q' }],
  ['x', { role: 'quantity', name: 'x' }],
  ['y', { role: 'quantity', name: 'y' }],
  ['z', { role: 'quantity', name: 'z' }],

  ['model object m. o. %', { role: 'object' }],
  ['state', { role: 'state' }],

  ['and &', { role: 'join', name: 'and' }],
  ['or | +', { role: 'join', name: 'or' }],
  ['-', { role: 'join', name: 'except' }],
  ['not !', { role: 'not' }],

  ['within w.', { role: 'near', name: 'within' }],
  ['near_to nto.', { role: 'near', name: 'near_to' }],
  ['beyond be.', { role: 'near', name: 'beyond' }],
  ['around a.', { role: 'grow', name: 'around' }],
  ['expand x.', { role: 'grow', name: 'expand' }],
  ['extend xt.', { role: 'grow', name: 'extend' }],

  ['neighbor nbr.', { role: 'bonded', name: 'neighbor' }],
  ['bound_to bto.', { role: 'bonded', name: 'bound_to' }],
  ['byres byresi byresidue br.', { role: 'complete', level: 'residue' }],
  ['byring', { role: 'complete', level: 'ring' }],
  ['bychain bc.', { role: 'complete', level: 'chain' }],
  ['byseg bysegi bysegment bs.', { role: 'complete', level: 'segment' }],
  ['bymolecule bymol bm.', { role: 'complete', level: 'molecule' }],
  ['byobject byobj bo.', { role: 'complete', level: 'object' }],
];

export const KEYWORDS: ReadonlyMap<string, Keyword> = new Map(
  SPELLINGS.flatMap(([spellings, keyword]) =>
    spellings.split(' ').map((spelling) => [spelling, keyword] as const),
  ),
);

/** Words worth suggesting for a typo: not the abbreviations and symbols. */
export const SUGGESTIONS = [...KEYWORDS.keys()].filter((word) => /^\w{3,}(\.\w+)?$/.test(word));

/** PyMOL keywords people will try before Heme has them. */
export const NOT_YET: ReadonlySet<string> = new Set(
  `acc. acceptors bca. bf. bonded bycalpha bycell byfrag byfragment cartoon_color center
  color custom deloc. delocalized don. donors f. fc. first fixed flag formal_charge fxd. gap guide
  hba. hbd. in l. label last like masked msk. nt. numeric_type origin p. partial_charge pc. pepseq
  pr. present protected ps. rank rep restrained ribbon_color rst. stereo text_type tt.`.split(
    /\s+/,
  ),
);
