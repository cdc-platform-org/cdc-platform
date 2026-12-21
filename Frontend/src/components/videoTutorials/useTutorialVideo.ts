// Loads the finished tutorial video of one item ("tool:<slug>", "product:<id>" or "custom:<id>") in the language the viewer picked last, else
// the site language, and lets the player switch it. The old video stays until the new one has loaded, and stays for good if that fails.
// Position and play/pause are kept by the player itself (InteractiveVideoPlayer.tsx swaps the file in place); rules: tutorialLanguage.ts.
// Shared by TutorialVideoSection (tool/product pages) and the "How to use AIA" dialog (aia/AiaTutorialModal.tsx). API: services/tutorialVideoService.ts.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { TutorialVideo, fetchTutorialVideo } from '../../services/tutorialVideoService';
import { betterLanguage, readPreferredLanguage, savePreferredLanguage } from './tutorialLanguage';

export function useTutorialVideo(itemKey: string | null) {
  const site = useRouter().locale ?? 'en';
  // The language picked in the player; it counts only under the site language it was picked in. A new object on every pick, so picking the
  // same language again after a failed load tries again.
  const [picked, setPicked] = useState<{ lang: string; under: string } | null>(null);
  // loaded: the first answer has come back (a video or "none"), so a caller can tell "still loading" from "no video".
  const [state, setState] = useState<{ video: TutorialVideo | null; loaded: boolean; itemKey: string | null }>({ video: null, loaded: !itemKey, itemKey });

  useEffect(() => {
    if (!itemKey) return;
    let alive = true;
    void (async () => {
      const wanted = (picked?.under === site ? picked.lang : null) ?? readPreferredLanguage(site) ?? site;
      let video = await fetchTutorialVideo(itemKey, wanted);
      const better = video && betterLanguage(video, wanted, site);
      if (better && alive) video = (await fetchTutorialVideo(itemKey, better)) ?? video;
      if (!alive) return;
      setState((old) => (!video && old.video && old.itemKey === itemKey ? old : { video, loaded: true, itemKey }));
    })();
    return () => { alive = false; };
  }, [itemKey, site, picked]);

  const switchLanguage = useCallback((lang: string) => { savePreferredLanguage(lang, site); setPicked({ lang, under: site }); }, [site]);

  // playerKey: another tutorial or another site language starts a fresh player; a language switch inside the player must not.
  return { video: state.video, loaded: state.loaded, playerKey: `${itemKey}|${site}`, switchLanguage };
}
