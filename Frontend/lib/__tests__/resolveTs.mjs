// Preload for `node --test` on lib/ TypeScript files: Node's type stripping needs explicit file extensions, but the app
// code imports its siblings the Next/TS way ('../src/utils/seo'). This resolve hook retries a failed relative import
// with ".ts" appended. Test-only - Next and tsc resolve these imports themselves.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (!specifier.startsWith('.') || /\.[cm]?[jt]sx?$/.test(specifier)) throw err;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
