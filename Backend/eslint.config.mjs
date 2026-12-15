// @ts-check
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'public/uploads/**'],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      // The codebase's existing convention for an intentionally-unused
      // parameter (e.g. paymentGatewayService.chargeCard's
      // _paymentMethodId/_amountTetri placeholders) is a leading
      // underscore, not omission — recognize it instead of flagging it.
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // `declare global { namespace Express { ... } }` is the standard,
      // Express-team-documented way to augment Request/Response with custom
      // fields (see middleware/auth.ts, routes/gigs.ts, server.ts, etc.) —
      // not a code smell to fix, this rule just doesn't have a carve-out
      // for ambient global augmentation.
      '@typescript-eslint/no-namespace': 'off',
      // 79 pre-existing uses across the codebase (error handlers, JSON
      // payloads, a handful of intentionally-loose admin/report shapes) —
      // downgraded to a visible warning rather than mass-edited in this
      // lint-introduction pass, which risks introducing real type bugs by
      // guessing at types under time pressure. Kept as `warn`, not `off`,
      // so new `any` usage is still visible in `pnpm lint` output.
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // jest.resetModules() + require() is the documented pattern this suite
    // uses to re-import a module under a different process.env value (see
    // services/__tests__/paymentGatewayService.test.ts) — a static import
    // can't be re-evaluated mid-file the way a dynamic require() can.
    files: ['src/**/__tests__/**/*.ts'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // Book Studio isolation (docs/plans/AI_BOOK_AUTHOR_AGENT.md §9B.1 rule 2): the standalone studio and the Digital
    // Market product agent must not import each other. Shared helpers (azureImageService, callTextModel, RunCost,
    // privateBlobStorage...) are consumed from their own modules or a neutral services/shared/ — never by reaching
    // into the other agent. The only bridge is the explicit one-way "send to store" action, which goes through a
    // public function of the store side, not through productAgent internals.
    files: ['src/services/bookStudio/**/*.ts', 'src/routes/admin/bookStudio/**/*.ts', 'src/schemas/bookStudio.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/productAgent', '**/productAgent/*', '**/routes/admin/adminProductAgent', '**/adminProductAgent'],
              message: 'Book Studio must stay isolated from the Digital Market product agent (plan §9B). Use a shared helper instead.',
            },
          ],
        },
      ],
    },
  },
  {
    // ...and the reverse direction: the product agent never depends on the studio.
    files: ['src/services/productAgent/**/*.ts', 'src/routes/admin/adminProductAgent.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/bookStudio', '**/bookStudio/*', '**/routes/admin/bookStudio', '**/schemas/bookStudio'], message: 'The product agent must not import Book Studio (plan §9B).' },
          ],
        },
      ],
    },
  },
  {
    // A .cjs file is CommonJS by definition (e.g. scripts/verify-cmo-migration.cjs,
    // run directly with `node`), so require() is its only import syntax.
    files: ['**/*.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  }
);
