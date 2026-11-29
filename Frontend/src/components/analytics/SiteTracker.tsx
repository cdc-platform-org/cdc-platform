// Mounts the self-hosted analytics tracker once for the whole site
// (rendered from pages/_app.tsx): a page view per route change plus the
// delegated click listener. Renders nothing. See utils/analyticsTracker.ts.
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { flushOnHide, handleClick, trackPageView } from '../../utils/analyticsTracker';

export default function SiteTracker() {
  const router = useRouter();

  useEffect(() => {
    trackPageView(window.location.pathname);
    const onRoute = (url: string) => trackPageView(url.split('?')[0].split('#')[0]);
    router.events.on('routeChangeComplete', onRoute);
    document.addEventListener('click', handleClick, true);
    document.addEventListener('visibilitychange', flushOnHide);
    return () => {
      router.events.off('routeChangeComplete', onRoute);
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('visibilitychange', flushOnHide);
    };
    // Subscribe once; router.events is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
