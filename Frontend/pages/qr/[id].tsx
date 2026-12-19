// /qr/<publicId> - the public photo page inside a LEGO QR code made from a photo or from Photos -> PDF (Backend services/qrUploads/qrViewer.ts).
// A phone that scans the code lands here and sees the photos at once, instead of a raw PDF that mobile browsers offer to download.
// UNLISTED and noindex (the link is only in the printed code). _app.tsx renders this route "bare": no site chrome, banners or page-view
// tracker (the id must not land in analytics). The shell is rendered per request (getServerSideProps, no ISR: a random id must never become
// a stored page) and the CDN may keep it 5 minutes per URL, since it holds nothing per id. The photos are fetched by the visitor's browser,
// so the owner's traffic count sees the visitor (services/qrViewerService.ts). UI: src/components/qrViewer/QrPhotoViewer.tsx.
import { useCallback, useEffect, useState } from 'react';
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import QrPhotoViewer from '../../src/components/qrViewer/QrPhotoViewer';
import { API_BASE_URL } from '../../src/services/apiClient';
import { fetchQrViewer, isQrViewerId, type QrViewerResult } from '../../src/services/qrViewerService';

const ROBOTS = 'noindex, nofollow, noarchive, nosnippet';
const apiOrigin = (() => { try { return new URL(API_BASE_URL).origin; } catch { return null; } })();

export default function QrViewerPage({ publicId }: { publicId: string }) {
  const { t } = useTranslation('qrViewer');
  const [state, setState] = useState<QrViewerResult | null>(null);

  const load = useCallback(() => {
    setState(null);
    void fetchQrViewer(publicId).then(setState);
  }, [publicId]);
  useEffect(load, [load]);

  const title = state?.status === 'ok' && state.data.title ? state.data.title : t('pageTitle');
  return (
    <>
      <Head>
        <title>{`${title} · CDC`}</title>
        <meta name="robots" content={ROBOTS} />
        <meta name="referrer" content="no-referrer" />
        <meta name="theme-color" content="#020617" />
        {apiOrigin && <link rel="preconnect" href={apiOrigin} crossOrigin="anonymous" />}
      </Head>
      <QrPhotoViewer state={state} onRetry={load} />
    </>
  );
}

// Per request, like pages/c/[secretToken].tsx. Before, fallback: 'blocking' without revalidate stored every regex-valid id anyone typed
// as a permanent ISR page (unbounded cache writes without sign-in). The short public s-maxage only spares the function for a burst of
// scans of one printed code; the photo data itself is never cached (the API answers no-store).
export const getServerSideProps: GetServerSideProps<{ publicId: string }> = async ({ params, res, locale }) => {
  res.setHeader('X-Robots-Tag', ROBOTS);
  res.setHeader('Referrer-Policy', 'no-referrer');
  const publicId = params?.id;
  if (!isQrViewerId(publicId)) return { notFound: true };
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return { props: { publicId, ...(await serverSideTranslations(locale ?? 'ka', ['qrViewer'])) } };
};
