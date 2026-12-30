import type { Legend, Rgb } from './types';

/** In ångströms from wall to wall: where the colours of hollows begin and end. */
export const NARROW = 2.4;
export const WIDE = 12;

/** What the colours of hollows mean, given those from narrow to wide. */
export const hollowsLegend = (colors: readonly Rgb[]): Legend => ({
  kind: 'ramp',
  title: 'Hollows, by width',
  note: 'Where water fits, with walls around it',
  colors,
  labels: ['A water, 2.4 Å', '12 Å or more'],
});
