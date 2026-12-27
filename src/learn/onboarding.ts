/**
 * The first-run walkthrough (E13-S14): six short steps about moving, selecting, showing and
 * colouring. It is skippable and can be replayed from the Learn panel.
 */
export interface WalkStep {
  readonly title: string;
  readonly text: string;
  /** A command the step offers to run, where trying it is better than reading about it. */
  readonly command?: string;
  /** What the step is about, for the part of the interface it points at. */
  readonly where: 'viewport' | 'sidebar' | 'sequence' | 'console' | 'toolbar';
}

export const WALKTHROUGH: readonly WalkStep[] = [
  {
    title: 'This is the structure',
    text: 'Drag with the left button to turn it, scroll to zoom, and drag with the right button to move it. Double-click an atom to centre on it. Nothing you do with the mouse changes the model.',
    where: 'viewport',
  },
  {
    title: 'Click to select',
    text: 'Click an atom and Heme selects its whole residue, in the 3D view and in the sequence strip. Shift-click adds more; Escape clears it. What is selected is called “sele”, so commands can use it.',
    where: 'viewport',
  },
  {
    title: 'Show and hide',
    text: 'Every object is drawn in one or more representations. “as cartoon” replaces them all with a ribbon; “show sticks” adds sticks on top of what is there.',
    command: 'as cartoon, polymer',
    where: 'sidebar',
  },
  {
    title: 'Colour it',
    text: 'Colours can be flat or follow a property: the chain, the element, how greasy a residue is, or how sure the experiment was. Try one chain per colour.',
    command: 'util.cbc',
    where: 'sidebar',
  },
  {
    title: 'The sequence',
    text: 'The strip under the viewport is the sequence of every chain that is turned on. Drag across it to select a stretch, and the 3D view follows. Gaps mean residues the experiment couldn’t see.',
    where: 'sequence',
  },
  {
    title: 'Everything is a command',
    text: 'Whatever you click runs a command, and the log shows it. Type one yourself, press Tab to complete it, or “help” to see them all. Undo takes any of it back.',
    where: 'console',
  },
];
