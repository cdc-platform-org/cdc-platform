/**
 * The "Practise by voice with the AI mentor" button for English-course lessons (personal-course LessonView and the catalog /courses/[id]/learn page).
 * Shown only for English courses and only to learners with full access (the AI calls cost money; the server re-checks both). The dialog
 * loads on click only, so the page pays nothing for it.
 */
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslation } from 'next-i18next';
import { Mic } from 'lucide-react';
import type { VoiceSource } from '../../services/englishVoiceService';
import { isEnglishCourse } from './isEnglishCourse';

const Dialog = dynamic(() => import('./EnglishVoicePractice'), { ssr: false });

interface Props { source: VoiceSource; texts: Array<string | null | undefined>; disabled?: boolean }

export default function VoicePracticeButton({ source, texts, disabled }: Props) {
  const { t } = useTranslation('englishVoice');
  const [open, setOpen] = useState(false);
  if (disabled || !isEnglishCourse(texts)) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="vip-btn-secondary inline-flex cursor-pointer items-center gap-1.5 text-sm">
        <Mic className="h-4 w-4" aria-hidden />
        {t('button')}
      </button>
      {open && <Dialog source={source} onClose={() => setOpen(false)} />}
    </>
  );
}
