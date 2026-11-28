/** @type {import('tailwindcss').Config} */
// Tailwind theme for the CDC frontend.
// Design tokens (2026-11 redesign): the brand colours come from the CDC logo
// (cyan / violet / indigo); the light, card-based look is inspired by a
// Figma e-learning template. Raw values live as CSS variables in
// styles/globals.css (:root and .dark) so light/dark switch in one place.

// One brand-tinted neutral scale replaces Tailwind's default `slate` AND
// `gray`. ~8,500 class usages across the app use those two palettes, so
// remapping them here moves every page to the new soft, slightly violet
// neutrals at once (Figma-style #F7F7F8-ish backgrounds, quiet borders,
// violet-navy dark mode that matches the logo) without touching 300 files.
// Shades keep roughly the same lightness as the Tailwind defaults so text
// contrast stays where it was (500 on white ≈ 5:1).
const neutral = {
  // v2 (2026-11-17): cool, faintly violet neutrals to match the logo.
  50: '#FAFAFC',
  100: '#F4F4F8',
  200: '#E9E9F1',
  300: '#D4D3E0',
  400: '#9D9BB2',
  500: '#6B6984',
  600: '#504E68',
  700: '#3A3852',
  800: '#23213B',
  900: '#14122B',
  950: '#09071A',
};

// rgb(var(--x) / <alpha-value>) lets `bg-cdc-primary/10` etc. work.
const token = (name) => `rgb(var(--cdc-${name}) / <alpha-value>)`;

module.exports = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
    "./styles/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        slate: neutral,
        gray: neutral,
        brand: {
          cyan: '#06b6d4',
          purple: '#7c3aed',
          darkBg: '#0b0f19',
        },
        // Semantic tokens for new/redesigned components. Prefer these over
        // raw palette classes so dark mode needs no extra `dark:` variants.
        cdc: {
          bg: token('bg'),             // page background
          surface: token('surface'),   // cards, header, panels
          border: token('border'),     // hairline borders
          ink: token('ink'),           // primary text
          muted: token('muted'),       // secondary text
          primary: token('primary'),   // main CTA / active state (violet)
          'primary-hover': token('primary-hover'),
          'primary-soft': token('primary-soft'), // tinted chips/badges bg
          'primary-ink': token('primary-ink'),   // violet for text/icons (lighter in dark mode)
          accent: token('accent'),     // cyan highlight from the logo
          'accent-soft': token('accent-soft'),
          night: token('night'),        // deep aurora band background
        },
        // Stage palette of the Aia demo page (/dashboard/aia-demo), taken from the CDC logo: neon cyan and
        // violet/magenta glow over a deep navy-indigo, silver metal. Fixed hex (the stage is always dark),
        // so `bg-aia-panel/70`, `from-aia-cyan/30` etc. work. Used only by src/components/aiaDemo.
        aia: {
          night: '#06051A',   // deepest: text on bright fills, bloom edge
          base: '#0A0820',    // page background
          panel: '#110E2B',   // cards
          raised: '#181438',  // hovered / raised surfaces
          line: '#2A2552',    // hairlines
          cyan: '#22D3EE',
          'cyan-soft': '#67E8F9',
          violet: '#8B5CF6',
          'violet-soft': '#C4B5FD',
          indigo: '#4F46E5',
          magenta: '#D946EF', // the glow under the "D" of the logo
          silver: '#CBD5E1',  // the metal of the letters
          ink: '#F4F3FF',     // primary text
          mute: '#A29FC4',    // secondary text (>= 7:1 on panel)
          faint: '#8582AE',   // tertiary text (>= 4.5:1 on panel)
        },
      },
      borderRadius: {
        card: '1.25rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(21 19 43 / 0.04), 0 1px 1px rgb(21 19 43 / 0.02)',
        'card-hover': '0 12px 32px -12px rgb(76 29 149 / 0.18), 0 2px 6px rgb(21 19 43 / 0.05)',
      },
      // `heading`: BPG ExtraSquare Mtavruli (next/font/local, --font-heading)
      // with a real self-hosted Inter (Fontsource, --font-fallback,
      // weight 600 to match this face's heavier letterforms) as the
      // fallback before generic sans-serif — not the bare string 'Inter'.
      // The heading variable is set in _app.tsx; the fallback is set on :root. See the
      // comment there for the known mixed-script-heading tradeoff of this
      // two-font-stack approach. `sans` (body text/inputs): 'GL-Kirovi'
      // removed (its @font-face and font FILE never existed together in
      // this repo — a real production 404 on every page, fixed 2026-09-07,
      // see globals.css's .app-shell comment) — .app-shell's
      // georgianSafeFont already wins on specificity everywhere this
      // matters, so 'Fira GO' is the effective first choice here now.
      fontFamily: {
        heading: ['var(--font-heading)', 'var(--font-fallback)', 'sans-serif'],
        sans: ['var(--font-georgian-safe)', 'var(--font-fallback)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
