// Public NFC business card at /c/<secretToken>. UNLISTED: reached only by the exact link written on the NFC chip / QR,
// not in the site menu, footer, sitemap or robots-allowed paths; noindex everywhere (meta, X-Robots-Tag header, robots.txt).
// A wrong or switched-off token is a plain 404. Server-rendered so the card paints at once on a phone and the status is real.
// No SiteHeader / SiteFooter / cookie banner / analytics: _app.tsx renders this route "bare" (the token is a secret and must
// never land in page-view analytics). 0 AI. The card face is src/components/nfcCard/NfcCardView.tsx.
import { useCallback, useEffect, useMemo } from 'react';
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import NfcCardView from '../../src/components/nfcCard/NfcCardView';
import { themeTokens } from '../../src/components/nfcCard/themes';
import { pickText } from '../../src/components/nfcCard/cardUtils';
import type { NfcCardLabels, PublicNfcCard } from '../../src/components/nfcCard/types';
import { fetchPublicNfcCard, nfcVcardUrl, sendNfcTap } from '../../src/services/nfcCardService';

const ROBOTS = 'noindex, nofollow, noarchive, nosnippet';
// Same shape as the labels the admin preview builds from the locale files.
const LABEL_KEYS: (keyof NfcCardLabels)[] = ['saveToContacts', 'saveToContactsAlt', 'whatsapp', 'showQr', 'qrTitle', 'qrHint', 'close', 'digitalCard'];

interface Props {
  card: PublicNfcCard;
  token: string;
}

export default function NfcCardPage({ card, token }: Props) {
  const router = useRouter();
  const { t } = useTranslation('nfcCard');
  const lang = router.locale || 'ka';

  const labels = useMemo(() => Object.fromEntries(LABEL_KEYS.map((key) => [key, t(key)])) as unknown as NfcCardLabels, [t]);

  // One count per browser tab session: a reload or "back" must not inflate the tap counter.
  useEffect(() => {
    const key = `nfc-tap:${token}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      /* private mode: counting twice is acceptable */
    }
    sendNfcTap(token);
  }, [token]);

  const changeLanguage = useCallback((next: string) => {
    void router.push(router.asPath, undefined, { locale: next, scroll: false });
  }, [router]);

  const name = pickText(card.fullName, card.fullNameKa, lang);
  const title = pickText(card.jobTitle, card.jobTitleKa, lang);

  return (
    <>
      <Head>
        <title>{`${name} · ${card.organization}`}</title>
        <meta name="robots" content={ROBOTS} />
        {/* The card link is a secret: never hand it to a site the visitor taps through to. */}
        <meta name="referrer" content="no-referrer" />
        <meta name="description" content={title} />
        <meta name="theme-color" content={themeTokens(card.theme).base} />
      </Head>
      <NfcCardView card={card} labels={labels} lang={lang} onLanguageChange={changeLanguage} qrSvg={card.qrSvg} vcardUrl={nfcVcardUrl(token)} variant="page" />
    </>
  );
}

export const getServerSideProps: GetServerSideProps<Props> = async ({ params, res, locale }) => {
  // Set before anything else so the 404 and error paths carry them too.
  res.setHeader('X-Robots-Tag', ROBOTS);
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');

  const token = typeof params?.secretToken === 'string' ? params.secretToken : '';
  if (!token) return { notFound: true };
  // A network / 5xx failure throws (a real error page) instead of pretending the card does not exist.
  const card = await fetchPublicNfcCard(token);
  if (!card) return { notFound: true };

  return { props: { card, token, ...(await serverSideTranslations(locale ?? 'ka', ['nfcCard'])) } };
};
