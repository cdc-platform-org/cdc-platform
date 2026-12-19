// /qr/<publicId> - the public photo page inside a LEGO QR code made from a photo or from Photos -> PDF (Backend services/qrUploads/qrViewer.ts).
// A phone that scans the code lands here and sees the photos at once, instead of a raw PDF that mobile browsers offer to download.
// UNLISTED and noindex (the link is only in the printed code). _app.tsx renders this route "bare": no site chrome, banners or page-view
// tracker (the id must not land in analytics). The shell is static (rendered once per id and cached); the photos are fetched by the
// visitor's browser so the owner's traffic count sees the visitor (services/qrViewerService.ts). UI: src/components/qrViewer/QrPhotoViewer.tsx.
import { useCallback, useEffect, useState } from 'react';
import type { GetStaticPaths, GetStaticProps } from 'next';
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

// No ids at build time; each one is rendered on its first visit and cached (the shell is the same for every id).
export const getStaticPaths: GetStaticPaths = async () => ({ paths: [], fallback: 'blocking' });

export const getStaticProps: GetStaticProps = async ({ params, locale }) => {
  const publicId = params?.id;
  if (!isQrViewerId(publicId)) return { notFound: true };
  return { props: { publicId, ...(await serverSideTranslations(locale ?? 'ka', ['qrViewer'])) } };
};
