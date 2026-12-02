import tseslint from 'typescript-eslint';

export const SOURCE_FILES = ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'];
export const SOURCE_IGNORES = [
  '**/node_modules/**', '**/deps/**', '**/vendor/**', '**/.git/**',
  '**/.tools/**', '**/.runtime/**', '**/runtime/**', '**/docs/**',
  '**/generated/**', '**/__generated__/**', '**/*.generated.*',
  '**/dist/**', '**/dist-*/**', '**/build/**', '**/coverage/**',
  '**/test-results/**', '**/playwright-report/**', '**/artifacts/**',
  '**/releases/**', '**/.cache/**', '**/.next/**', '**/.turbo/**',
];

// Deliberately curated correctness rules: no formatting or unused-code sweep.
// TypeScript's compiler remains the separate type-checking gate.
const correctnessRules = {
  'constructor-super': 'error',
  'for-direction': 'error',
  'getter-return': 'error',
  'no-async-promise-executor': 'error',
  'no-class-assign': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-const-assign': 'error',
  'no-constant-binary-expression': 'error',
  // Explicit control-byte patterns are intentional input-validation guards.
  // Regex validity is still enforced by no-invalid-regexp and the parser.
  'no-debugger': 'error',
  'no-dupe-args': 'error',
  'no-dupe-else-if': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-empty-character-class': 'error',
  'no-eval': ['error', { allowIndirect: false }],
  'no-ex-assign': 'error',
  'no-fallthrough': 'error',
  'no-func-assign': 'error',
  'no-implied-eval': 'error',
  'no-import-assign': 'error',
  'no-invalid-regexp': 'error',
  'no-loss-of-precision': 'error',
  'no-new-func': 'error',
  'no-new-native-nonconstructor': 'error',
  'no-obj-calls': 'error',
  'no-prototype-builtins': 'error',
  'no-self-assign': 'error',
  'no-setter-return': 'error',
  'no-sparse-arrays': 'error',
  'no-this-before-super': 'error',
  'no-unexpected-multiline': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-optional-chaining': 'error',
  'no-useless-backreference': 'error',
  'no-with': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
};

export default [
  { name: 'anygrok/source-ignores', ignores: SOURCE_IGNORES },
  {
    name: 'anygrok/source-correctness',
    files: SOURCE_FILES,
    linterOptions: { noInlineConfig: true },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // Core eval rules resolve these globals; local shadowing still uses scope.
      globals: {
        eval: 'readonly', Function: 'readonly',
        setTimeout: 'readonly', setInterval: 'readonly', execScript: 'readonly',
        globalThis: 'readonly', global: 'readonly', window: 'readonly',
      },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: correctnessRules,
  },
  {
    name: 'anygrok/typescript-correctness',
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-dupe-class-members': 'error',
      '@typescript-eslint/no-duplicate-enum-values': 'error',
      '@typescript-eslint/no-misused-new': 'error',
      '@typescript-eslint/no-non-null-asserted-optional-chain': 'error',
      '@typescript-eslint/no-unsafe-declaration-merging': 'error',
    },
  },
  {
    name: 'anygrok/javascript-class-members',
    files: ['**/*.{js,jsx,mjs,cjs}'],
    rules: { 'no-dupe-class-members': 'error' },
  },
  {
    name: 'anygrok/commonjs',
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
  },
];
