import js from '@eslint/js';
import globals from 'globals';

export default [
  // src/rec/ is a vendored copy of argmax-books engine/, checked byte for byte by test/rec-manifest.test.js.
  {
    ignores: [
      'node_modules/',
      'dist/',
      '.wrangler/',
      'src/rec/',
      'public/search/',
      'public/collections/',
      'public/collections-have.js',
      'public/discover/*.mjs',
      'public/discover/search-sheet.js',
      'public/discover/cover-box.js',
      'public/discover/typo.js',
      'public/discover/clubs-menu.js', // synced from stoareads-website shared/, checked by MANIFEST.json
      // Copies of stoareads-website shared/onboarding/ (scripts/discover-sync.js), checked byte for byte.
      'public/onboarding/onboarding.js',
      'public/onboarding/stars.js',
      'public/onboarding/dom.js',
    ],
  },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  // Browser code: plain ES modules served as-is.
  { files: ['public/**/*.js'], languageOptions: { globals: globals.browser } },
  // Shared API and Cloudflare Worker: web-standard globals only, so it runs on both hosts.
  { files: ['src/**/*.js'], languageOptions: { globals: { ...globals.serviceworker, console: 'readonly' } } },
  { files: ['server.js', 'test/**/*.js', 'scripts/**/*.js', '*.config.js'], languageOptions: { globals: globals.node } },
  // P2 13 (Juno): every UI string uses curly apostrophes ("Can’t go", "You’re invited"). A straight one between two
  // letters in a string or template literal fails the lint; code that needs one (a selector, a regex) uses a
  // single-line eslint-disable with its reason.
  {
    files: ['public/**/*.js'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "Literal[value=/\\p{L}'\\p{L}/u]", message: 'Use a curly apostrophe (’) in UI text (P2 13).' },
        { selector: "TemplateElement[value.raw=/\\p{L}'\\p{L}/u]", message: 'Use a curly apostrophe (’) in UI text (P2 13).' },
      ],
    },
  },
  // The shelf's measuring page runs in a browser (test/shelf3/measure.html), served locally only.
  { files: ['test/shelf3/measure.js'], languageOptions: { globals: globals.browser } },
];
