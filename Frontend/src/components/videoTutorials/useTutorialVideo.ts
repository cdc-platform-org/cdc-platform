// Loads the finished tutorial video of one item ("tool:<slug>", "product:<id>" or "custom:<id>") in the visitor's site language and lets
// the player switch the video language, continuing where the old language stopped. The old video stays until the new one has loaded.
// Shared by TutorialVideoSection (tool/product pages) and the "How to use AIA" dialog (aia/AiaTutorialModal.tsx). API: services/tutorialVideoService.ts.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { TutorialVideo, fetchTutorialVideo } from '../../services/tutorialVideoService';

export function useTutorialVideo(itemKey: string | null) {
  const { locale } = useRouter();
  // The language picked in the player and where the old one stopped; it counts only under the site language it was picked in,
  // so switching the site language starts that language's video from the beginning again.
  const [picked, setPicked] = useState<{ lang: string; at: number; under: string | undefined } | null>(null);
  const current = picked && picked.under === locale ? picked : null;
  const lang = current?.lang ?? locale ?? 'en';
  // loaded: the first answer has come back (a video or "none"), so a caller can tell "still loading" from "no video".
  const [state, setState] = useState<{ video: TutorialVideo | null; loaded: boolean }>({ video: null, loaded: !itemKey });

  useEffect(() => {
    if (!itemKey) return;
    let alive = true;
    void fetchTutorialVideo(itemKey, lang).then((video) => { if (alive) setState({ video, loaded: true }); });
    return () => { alive = false; };
  }, [itemKey, lang]);

  const switchLanguage = useCallback((code: string, fraction: number) => setPicked({ lang: code, at: fraction, under: locale }), [locale]);

  return { video: state.video, loaded: state.loaded, startFraction: current?.at ?? 0, switchLanguage };
}
