import check from '../../../design-system/app/icons/check.svg?raw';
import chevronLeft from '../../../design-system/app/icons/chevron-left.svg?raw';
import chevron from '../../../design-system/app/icons/chevron-right.svg?raw';
import close from '../../../design-system/app/icons/close.svg?raw';
import copy from '../../../design-system/app/icons/copy.svg?raw';
import grid from '../../../design-system/app/icons/grid.svg?raw';
import image from '../../../design-system/app/icons/image.svg?raw';
import more from '../../../design-system/app/icons/more.svg?raw';
import palette from '../../../design-system/app/icons/palette.svg?raw';
import pause from '../../../design-system/app/icons/pause.svg?raw';
import play from '../../../design-system/app/icons/play.svg?raw';
import plus from '../../../design-system/app/icons/plus.svg?raw';
import question from '../../../design-system/app/icons/question.svg?raw';
import search from '../../../design-system/app/icons/search.svg?raw';
import share from '../../../design-system/app/icons/share.svg?raw';
import sidebar from '../../../design-system/app/icons/sidebar.svg?raw';
import sliders from '../../../design-system/app/icons/sliders.svg?raw';
import terminal from '../../../design-system/app/icons/terminal.svg?raw';
import chart from '../icons/chart.svg?raw';
import eyeOff from '../icons/eye-off.svg?raw';
import eye from '../icons/eye.svg?raw';
import fit from '../icons/fit.svg?raw';
import molecule from '../icons/molecule.svg?raw';
import redo from '../icons/redo.svg?raw';
import ruler from '../icons/ruler.svg?raw';
import sequence from '../icons/sequence.svg?raw';
import sparkle from '../icons/sparkle.svg?raw';
import undo from '../icons/undo.svg?raw';

const ICONS = {
  chart,
  check,
  chevron,
  chevronLeft,
  close,
  copy,
  eye,
  eyeOff,
  fit,
  grid,
  image,
  molecule,
  more,
  palette,
  pause,
  play,
  plus,
  question,
  redo,
  ruler,
  search,
  sequence,
  share,
  sidebar,
  sliders,
  sparkle,
  terminal,
  undo,
};
export type IconName = keyof typeof ICONS;

/** A 16 px line icon in the text colour. Decorative: whatever holds it needs its own label. */
export function Icon(props: { name: IconName }) {
  return (
    <span
      class="icon"
      aria-hidden="true"
      // eslint-disable-next-line solid/no-innerhtml -- our own SVG files, bundled at build time
      innerHTML={ICONS[props.name].replaceAll('"#000"', '"currentColor"')}
    />
  );
}
