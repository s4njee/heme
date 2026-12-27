import { isLight } from '../../engine/color';
import { useApp } from '../../state/app';

/**
 * What plots are drawn with. They are saved as files, where the page's styles don't reach, so
 * these are values and not variables. They follow the background of the 3D view, for a figure
 * and a picture to go together.
 */
export interface Ink {
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly grid: string;
  readonly axis: string;
  /** For a single series. */
  readonly data: string;
  readonly areas: readonly [least: string, usual: string];
  readonly warn: string;
  readonly bad: string;
  /** From far to near. */
  readonly ramp: readonly string[];
}

const DARK: Ink = {
  surface: '#0c0909',
  text: '#f2f2f2',
  muted: '#aeaeae',
  grid: '#262323',
  axis: '#454545',
  data: '#4a9ff0',
  areas: ['#13243a', '#1d3d63'],
  warn: '#f2cf76',
  bad: '#f17471',
  ramp: ['#0f1318', '#12263c', '#1b4672', '#2f74b8', '#6fb1f0', '#d3e7fc'],
};
const LIGHT: Ink = {
  surface: '#ffffff',
  text: '#1a1616',
  muted: '#575050',
  grid: '#e9e6e6',
  axis: '#a8a2a2',
  data: '#1f6fc0',
  areas: ['#e3eefa', '#bcd7f3'],
  warn: '#c98500',
  bad: '#b3202a',
  ramp: ['#f7f9fc', '#dbe8f6', '#a9cbee', '#5b9bdc', '#1f6fc0', '#0c3868'],
};

export const FONT = "'Xcalibur Inter', Inter, system-ui, sans-serif";

export function useInk(): () => Ink {
  const app = useApp();
  return () => (isLight(app.view()?.background ?? 0) ? LIGHT : DARK);
}
