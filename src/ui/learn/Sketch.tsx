import { createMemo, For, Show } from 'solid-js';
import type { FlatDrawing } from '../../engine';
import { bondPath, ELEMENTS, Halo, signOf } from '../analysis/LigandDrawing';
import { useInk } from '../analysis/ink';

const NONMETALS = new Set([
  'H',
  'D',
  'B',
  'C',
  'N',
  'O',
  'F',
  'Si',
  'P',
  'S',
  'Cl',
  'Se',
  'Br',
  'I',
]);
const SUBSCRIPTS = ['', '', '₂', '₃', '₄'];

/** A molecule drawn flat, with nothing around it: an amino acid’s side chain, or a ligand. */
export function Sketch(props: {
  drawing: FlatDrawing;
  /** What it is, for those who can’t see it. */
  label: string;
  width?: number;
  height?: number;
}) {
  const ink = useInk();
  const width = () => props.width ?? 300;
  const height = () => props.height ?? 160;
  /** Room for a label such as H₃N⁺ at the edge. */
  const margin = 26;
  const frame = createMemo(() => {
    const { atoms } = props.drawing;
    const xs = atoms.map(({ at }) => at[0]);
    const ys = atoms.map(({ at }) => at[1]);
    const [west, east] = [Math.min(...xs), Math.max(...xs)];
    const [south, north] = [Math.min(...ys), Math.max(...ys)];
    const fit = Math.min(
      34,
      (width() - 2 * margin) / Math.max(0.8, east - west),
      (height() - 2 * margin) / Math.max(0.8, north - south),
    );
    return {
      scale: fit,
      west,
      north,
      left: (width() - (east - west) * fit) / 2,
      top: (height() - (north - south) * fit) / 2,
    };
  });
  const fontSize = () => Math.max(8, Math.min(13, frame().scale * 0.48));
  const x = (at: readonly [number, number]) => {
    const { left, west, scale } = frame();
    return left + (at[0] - west) * scale;
  };
  const y = (at: readonly [number, number]) => {
    const { top, north, scale } = frame();
    return top + (north - at[1]) * scale;
  };
  /**
   * Such as OH, or HO where the bond comes from the right. The shift keeps the element's own
   * letter on the end of its bonds. Those of a carbon go without saying, and
   * what holds a metal has given its hydrogen up.
   */
  const label = (index: number) => {
    const { atoms, bonds } = props.drawing;
    const { element, charge, hydrogens, at } = atoms[index]!;
    const sign = signOf(charge);
    const others = bonds.flatMap(({ a, b }) => (a === index ? [b] : b === index ? [a] : []));
    const onMetal = others.some((other) => !NONMETALS.has(atoms[other]!.element));
    if (element === 'C' || hydrogens === 0 || onMetal) {
      return { text: `${element}${sign}`, shift: 0 };
    }
    const own = `H${hydrogens > 1 ? (SUBSCRIPTS[hydrogens] ?? '') : ''}`;
    const lean = others.reduce((sum, other) => sum + atoms[other]!.at[0] - at[0], 0);
    const shift = hydrogens > 1 ? 0.55 : 0.36;
    return lean > 0.2
      ? { text: `${own}${element}${sign}`, shift: -shift }
      : { text: `${element}${own}${sign}`, shift };
  };
  const light = () => ink().surface === '#ffffff';
  const colorOf = (element: string) => ELEMENTS[element]?.[light() ? 1 : 0] ?? ink().text;
  return (
    <svg
      class="sketch"
      role="img"
      aria-label={props.label}
      viewBox={`0 0 ${width()} ${height()}`}
      style={{ background: ink().surface }}
    >
      <For each={props.drawing.bonds}>
        {({ a, b, order }) => (
          <path
            d={bondPath(props.drawing, a, b, order)
              .map(([from, to]) => `M${x(from)} ${y(from)}L${x(to)} ${y(to)}`)
              .join('')}
            stroke={ink().text}
            stroke-width={1.5}
            stroke-linecap="round"
          />
        )}
      </For>
      <For each={props.drawing.atoms}>
        {(atom, index) => {
          const { element, at, charge, name } = atom;
          return (
            <Show when={element !== 'C' || charge !== 0}>
              <Halo
                x={x(at) + label(index()).shift * fontSize()}
                y={y(at)}
                size={fontSize()}
                color={colorOf(element)}
                title={name}
                strong
              >
                {label(index()).text}
              </Halo>
            </Show>
          );
        }}
      </For>
    </svg>
  );
}
