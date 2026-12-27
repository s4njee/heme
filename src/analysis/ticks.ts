/** Round numbers from `low` to `high`, about `most` of them at the most. */
export function ticks(low: number, high: number, most: number): number[] {
  const step = roundStep((high - low) / Math.max(1, most));
  const found: number[] = [];
  for (let i = Math.ceil(low / step); i * step <= high + step * 1e-6; i++) found.push(i * step);
  return found;
}

/** The first of 1, 2, 5, 10, 20, 50… that isn't less. */
export function roundStep(least: number): number {
  if (!(least > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 5, 10].find((one) => one * power >= least * 0.999)! * power;
}

/** The places in a list of residues whose numbers are worth writing, with room between them. */
export function numberedPlaces(numbers: readonly string[], most: number): number[] {
  const step = Math.max(5, roundStep(numbers.length / Math.max(1, most)));
  const found: number[] = [];
  numbers.forEach((number, place) => {
    if (!/^-?\d+$/.test(number) || Number(number) % step !== 0) return;
    if (found.length === 0 || place - found.at(-1)! >= step * 0.7) found.push(place);
  });
  return found;
}
