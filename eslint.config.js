import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** In the control room's page every log text is untrusted: the DOM is built with textContent and createElement only. */
const NO_HTML_SINKS = [
  { selector: "MemberExpression[property.name=/^(innerHTML|outerHTML)$/]", message: 'Build the DOM with createElement and textContent (log text is untrusted).' },
  { selector: "CallExpression[callee.property.name=/^(insertAdjacentHTML|createContextualFragment)$/]", message: 'Build the DOM with createElement and textContent (log text is untrusted).' },
  { selector: "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]", message: 'document.write is not allowed.' },
  { selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value=/^(style|on.*)$/]", message: 'No inline style or event attributes (the page runs under a strict Content-Security-Policy).' },
  { selector: "CallExpression[callee.name=/^(eval|Function)$/]", message: 'No eval.' },
];

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'schemas/**', '.claude/**', '.handoff/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['src/ui/web/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...NO_HTML_SINKS],
    },
  },
);
