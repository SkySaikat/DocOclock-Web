import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Baseline (1 Jan 2027, slice D): recommended rules pass with warnings only.
// Legacy debt is warnings, not silence: 218 no-explicit-any, 97 unused-vars,
// 8 preserve-caught-error, 1 ban-ts-comment at adoption. Tighten to errors
// per-rule as counts reach zero; do not add new warnings.
export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'android/**',
      'public/**',
      'dev-mocks/**', // fictional preview fixtures
      'docs/**', // figma workflow scripts, not app code
      'supabase/functions/**', // Deno runtime, checked by deployment
      'scripts/**', // node test/SEO scripts
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      'preserve-caught-error': 'warn',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
