/**
 * ESLint 9 flat config (replaces .eslintrc.json when Next 16 dropped `next lint` and the legacy config format).
 * Same rule set as before: Next core-web-vitals + typescript-eslint recommended, with the project's three tweaks.
 * Rules that eslint-config-next 16 newly turns on (React-compiler-era react-hooks checks) are kept visible as warnings
 * so lint stays green while the existing code is cleaned up gradually.
 */
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'react/no-unescaped-entities': 'warn',
      // New in eslint-config-next 16 (react-hooks v7): reported, not blocking.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  { ignores: ['.next/**', '.next-verify/**', 'node_modules/**', 'next-env.d.ts', 'public/**'] },
];

export default eslintConfig;
