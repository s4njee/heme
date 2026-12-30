import type { Legend, Rgb } from './types';

/** What the colours of the field lines mean, given those from negative to positive. */
export const fieldLegend = (colors: readonly Rgb[]): Legend => ({
  kind: 'ramp',
  title: 'Electric field',
  note: 'Rough estimate, from charged groups only',
  colors,
  labels: ['Negative', 'Positive'],
});
