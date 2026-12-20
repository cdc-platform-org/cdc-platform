import path from 'path';
import { fileURLToPath } from 'url';
import { withSentryConfig } from '@sentry/nextjs/config';
import pkg from './next-i18next.config.js';
const { i18n } = pkg;

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const BASELINE_SECURITY_HEADERS = [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Camera/microphone are used by the live avatar and exam proctoring; everything else is off.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(self), usb=(), bluetooth=()' },
          { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  i18n,
  reactStrictMode: true,
  // Remote hosts next/image may load. Cloudinary hosts the About page's
  // sample CDC certificates (src/components/about/ecosystem).
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'res.cloudinary.com' }],
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Public NFC business card /c/<secretToken> (pages/c/[secretToken].tsx) is unlisted: never indexed, and its secret URL
  // is never sent along as a Referer when the visitor taps through to a website. (The page sets the same headers itself;
  // this also covers a static 404 / error render.)
  async headers() {
    return [
      // Security audit F8 (2026-12-05): baseline headers for every page except the NFC card (it has its own, stricter
      // Referrer-Policy below). The enforced CSP part is only the low-risk set that cannot break a page: no plugins,
      // no injected <base>, no framing by other sites (the Design Studio frames its own same-origin /studio files).
      // A full script-src policy needs nonces for Next's inline scripts and a report-only trial first (follow-up).
      {
        source: '/((?!c/).*)',
        headers: BASELINE_SECURITY_HEADERS,
      },
      // With i18n the pattern above needs a path after the locale, so the home page ('/' -> '/ka', '/en', ...) is listed.
      {
        source: '/',
        headers: BASELINE_SECURITY_HEADERS,
      },
      {
        source: '/c/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
  // /login and /register used to be unfinished stub pages (a form with no handler and no Google button), so anyone
  // who typed them on aia.cdc.org.ge or www.cdc.org.ge met a dead form. The real pages live under /auth/*; this sends
  // the bare URLs there (temporary redirect, locale prefix and query such as ?redirect= are kept by Next).
  async redirects() {
    return [
      // The video tutorial agent moved into /admin/tutorials (one "ვიდეო გზამკვლევი" page); old links keep working.
      { source: '/admin/video-tutorials', destination: '/admin/tutorials', permanent: true },
      // The two product creators (AI product agent + studio pipeline) became tabs of ONE Product & Etsy Studio; old bookmarks keep working.
      { source: '/admin/product-agent', destination: '/admin/product-studio?tab=agent', permanent: true },
      { source: '/admin/studio-pipeline', destination: '/admin/product-studio?tab=create', permanent: true },
      { source: '/login', destination: '/auth/login', permanent: false },
      { source: '/register', destination: '/auth/register', permanent: false },
      // The RAG knowledge base page was merged into the Aia knowledge centre (one place for tools, links, sources, media, agents).
      { source: '/admin/bot-knowledge', destination: '/admin/aia/knowledge?tab=sources', permanent: false },
      // The old 2-step "AI Career Test" form was retired in favour of Aia's free diagnostic (/skill-test, the hero's main
      // button). Old bookmarks, shared links and DB banners keep working: Next applies this to every locale prefix
      // (/en/career-test -> /en/skill-test) and keeps the query string. Past results stay readable at /dashboard/career-quiz.
      { source: '/career-test', destination: '/skill-test', permanent: true },
    ];
  },
  async rewrites() {
    const target = process.env.NEXT_LOCAL_API_PROXY_TARGET;
    if (!target || process.env.NODE_ENV === 'production') return [];

    const backend = new URL(target);
    if (!['localhost', '127.0.0.1'].includes(backend.hostname)) return [];

    return [
      ...['auth', 'site-content', 'notifications', 'products', 'childrens-books', 'courses', 'live-trainings'].map((route) => ({
        source: `/api/${route}/:path*`,
        destination: `${backend.origin}/api/${route}/:path*`,
      })),
    ];
  },
  // Azure Web App (Linux container) deployment — see Frontend/Dockerfile —
  // needs the self-contained server bundle standalone mode produces
  // (.next/standalone/server.js + only the node_modules it actually
  // traces as used) rather than shipping the full node_modules tree into
  // the image. Vercel's own build pipeline ignores this setting entirely
  // (it has its own packaging), so this is additive, not a Vercel-breaking
  // change — the app still deploys identically there if it's ever used
  // again.
  output: 'standalone',
  // Next 16 infers the tracing root from workspace markers, which in a full checkout is the repo root and would move
  // the standalone server to .next/standalone/Frontend/server.js. Pin it to this folder like Next 14 did.
  outputFileTracingRoot: projectRoot,
  // instrumentation.ts (Sentry server/edge init) runs by default since Next 15 - the old experimental.instrumentationHook
  // switch is gone. serverExternalPackages / outputFileTracingIncludes left `experimental` in Next 15/16.
  // Sentry's server SDK (via @sentry/server-utils) pulls in
  // @apm-js-collab/tracing-hooks, which ships ESM-only .mjs files for its
  // Node diagnostics_channel auto-instrumentation. Next's webpack
  // server bundle tries to require() these like any other node_modules
  // dependency and fails with "ESM packages need to be imported instead
  // of required" (surfaces as a Vercel build warning/error). Listing
  // these here tells Next to leave them external and let Node's own
  // module loader resolve them at runtime instead of bundling them —
  // `transpilePackages` is the wrong knob for this: it would force
  // webpack to bundle the ESM code through the CJS pipeline and hit the
  // same mismatch, rather than avoiding it.
  serverExternalPackages: [
    '@sentry/nextjs',
    '@sentry/node',
    '@sentry/core',
    '@sentry/server-utils',
    '@apm-js-collab/tracing-hooks',
  ],
  // Root cause of the Educator Hub (and, latent, every other
  // serverSideTranslations-using page's) raw-i18n-key production bug:
  // next-i18next resolves which locale JSON files to load per request by
  // calling fs.readdirSync() on public/locales/<locale>/ at request time
  // (see createConfig.js). Next's `output: 'standalone'` build traces
  // files via static analysis (Node File Trace) plus observing ACTUAL
  // reads made while prerendering getStaticProps pages at build time — a
  // getServerSideProps page's fs.readdirSync() never executes at build
  // time, so NFT has no way to discover it, and most of
  // public/locales/**/*.json silently never made it into
  // .next/standalone/public/. Frontend/Dockerfile already re-copies the
  // full public/ directory as a mitigation (and does so in the right
  // order), but that makes correctness depend entirely on deploy-pipeline
  // plumbing nobody is reminded to preserve. Forcing the include here
  // fixes it at the framework level, independent of Docker/CI: it
  // guarantees every locale namespace file ships inside
  // .next/standalone/public/locales/ for every route, however it's
  // eventually deployed.
  //
  // The same blind spot applies to next-i18next.config.js itself:
  // serverSideTranslations() loads it with a runtime
  // fs.existsSync(path.resolve('./next-i18next.config.js')) that NFT cannot
  // see. After the Next 16 upgrade the Vercel function bundles no longer
  // contained it, so every getServerSideProps page calling
  // serverSideTranslations (e.g. /store/[id]) answered 500 "next-i18next was
  // unable to find a user config at /var/task/next-i18next.config.js"
  // (2026-12-06). Listing it here ships it with every route.
  outputFileTracingIncludes: {
    '/**': ['./public/locales/**/*.json', './next-i18next.config.js'],
  },
  // Next's webpack config only auto-derives the "@/*" alias from
  // tsconfig.json when moduleResolution is "node"/"node10"/etc — it doesn't
  // recognize "bundler" (a newer TS mode), so the alias silently stops
  // resolving at build/runtime even though `tsc --noEmit` still passes
  // (type-checking and webpack bundling resolve modules differently). This
  // sets the alias explicitly so it works regardless of that tsconfig setting.
  webpack: (config) => {
    config.resolve.alias['@'] = projectRoot;
    return config;
  },
};

// Wraps the config to auto-inject instrumentation-client.ts into the client
// bundle and (optionally) upload source maps to Sentry on build. Source map
// upload only activates once SENTRY_ORG/SENTRY_PROJECT/SENTRY_AUTH_TOKEN are
// set (an org account this project doesn't have yet) — until then it's a
// no-op and the build behaves exactly as before. `silent: true` keeps that
// no-op quiet in CI instead of a confusing "no auth token" warning on every
// build.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  telemetry: false,
  webpack: { treeshake: { removeDebugLogging: true } },
});
