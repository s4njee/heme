import js from '@eslint/js';
import solid from 'eslint-plugin-solid/configs/typescript';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist', 'node_modules', 'design-system', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ['src/**/*.{ts,tsx}'], ...solid, languageOptions: { globals: globals.browser } },
  // Parts of these scripts run in Node and parts in the page.
  { files: ['scripts/**'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    // Plan D4 / E0-S13: Mol* stays behind the Engine interface, so it can be replaced.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/engine/molstar/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['molstar', 'molstar/*'],
              message: 'Only src/engine/molstar may import Mol*.',
            },
            { group: ['rxjs', 'rxjs/*'], message: 'Observables stay inside src/engine/molstar.' },
            {
              group: ['**/engine/molstar/*', '**/molstar/render/*', '**/molstar/structure/*'],
              message: 'Import from src/engine instead.',
            },
          ],
        },
      ],
    },
  },
  {
    // Structure code must not reach into rendering: v2 replaces only the latter.
    files: ['src/engine/molstar/structure/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../render/*',
                'molstar/lib/mol-canvas3d/*',
                'molstar/lib/mol-gl/*',
                'molstar/lib/mol-repr/*',
                'molstar/lib/mol-plugin/*',
              ],
              message: 'Structure code must not depend on rendering.',
            },
          ],
        },
      ],
    },
  },
);
