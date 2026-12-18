import Document, { Html, Head, Main, NextScript, DocumentContext } from 'next/document';

// Runs before hydration/first paint on every page, so the `dark` class is
// correct immediately — no flash of the wrong theme, and no race with
// React mounting (the previous approach only set this from a useEffect on
// the homepage, so every other route ignored the saved preference and a
// user's dark-mode choice could appear "stuck" once they navigated away).
const themeInitScript = `
(function () {
  try {
    if (localStorage.getItem('darkMode') === 'true') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default class MyDocument extends Document {
  static async getInitialProps(ctx: DocumentContext) {
    const initialProps = await Document.getInitialProps(ctx);
    return { ...initialProps, locale: ctx.locale ?? 'ka' };
  }

  render() {
    // Was hardcoded to "en" regardless of the actual active locale — wrong
    // for accessibility (screen readers) and SEO on every Georgian page,
    // which is most of the site's default traffic.
    const locale = (this.props as { locale?: string }).locale ?? 'ka';
    const standaloneApp = this.props.__NEXT_DATA__.page === '/dxf' || this.props.__NEXT_DATA__.page === '/aia';
    // translate="no" + class "notranslate" + the google meta below: the site ships its own language switcher, and a
    // browser translator (Google Translate, Chrome "Translate this page") rewriting React's text nodes crashes the page
    // with NotFoundError on insertBefore/removeChild. src/utils/patchDomForTranslate.ts is the fallback for translators
    // and extensions that ignore these hints. The class is added with classList elsewhere (dark mode), so it stays.
    return (
      <Html lang={locale} translate="no" className="notranslate">
        <Head>
          <meta name="google" content="notranslate" />
          {/* Removed a duplicated block of homepage-hardcoded OG/Twitter/canonical/hreflang/JSON-LD
              tags that used to render here on every route, overriding each page's own SEOHead tags.
              SEOHead (src/components/seo/SEOHead.tsx) is the single source of truth for these now. */}
          <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
          {/* The standalone apps (Photo to CNC DXF: pages/dxf, "/" on dxf.cdc.org.ge; Aia: pages/aia, "/" on aia.cdc.org.ge) set their own icons in their page Head;
              the CDC favicons are left out there so the browser tab does not show the CDC mark. */}
          {!standaloneApp && (
            <>
              <link rel="icon" href="/favicon.ico" />
              <link rel="shortcut icon" href="/favicon.ico" />
              <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
              <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
              <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
            </>
          )}
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}
