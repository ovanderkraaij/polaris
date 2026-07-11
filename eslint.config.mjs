// Flat ESLint config (ESLint 10). Correctness only — Prettier owns formatting
// (eslint-config-prettier, applied last, disables stylistic rules that would clash).
//
// ESLint 10 requires Node >=20.19; the repo runs Node 24 LTS — pinned in lockstep
// across .nvmrc, the service Dockerfiles, and gradle.properties (nodeVersion).
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import configPrettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      'frontend/dist/**',
      'backend/data/**',
      'docs/**',
      '**/*.min.js',
    ],
  },

  // Backend — Node.js, CommonJS (require/module.exports)
  {
    files: ['backend/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },

  // Frontend — Vue 3 + TypeScript (browser)
  {
    files: ['frontend/**/*.{js,ts,mts,vue}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      ...pluginVue.configs['flat/recommended'],
    ],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
      // vue-eslint-parser (from eslint-plugin-vue) parses .vue SFCs and delegates
      // <script lang="ts"> blocks to the TypeScript parser.
      parserOptions: {
        parser: tseslint.parser,
        ecmaVersion: 2023,
        sourceType: 'module',
      },
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-unused-vars': 'off',
    },
  },

  // Keep last: disable formatting rules that conflict with Prettier.
  configPrettier,
);
