/**
 * "Choose a backing track" card: one audio file becomes a one-track song in the stem mixer, so the Vocal Booth and the karaoke
 * screen work with any song or instrumental without opening stems first. Shown by those two modes while no song is loaded.
 * Not here: loading and mixing (hooks/useStemStudio.ts).
 */
import { useRef } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton } from '../../tools/ToolShell';
import type { StemStudio } from '../hooks/useStemStudio';
import { Panel } from '../ui';

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac';

/** `testPrefix` keeps each mode's test ids (booth-backing-file, karaoke-backing-file, ...) apart. */
export default function BackingChooser({ stems, hint, testPrefix }: { stems: StemStudio; hint: string; testPrefix: string }) {
  const { t } = useTranslation('audioStudioPro');
  const input = useRef<HTMLInputElement>(null);
  return (
    <Panel title={t('booth.backingTitle')} hint={hint}>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} data-testid={`${testPrefix}-backing-file`} onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void stems.load([{ key: 'other', file }]);
      }} />
      <button type="button" className={toolPrimaryButton} disabled={stems.status === 'loading'} onClick={() => input.current?.click()} data-testid={`${testPrefix}-choose-backing`}>
        {stems.status === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />}{t('booth.chooseBacking')}
      </button>
      {stems.errorCode && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">{t(`stems.errors.${stems.errorCode}`, { minutes: 6 })}</p>}
      <p className="text-xs text-cdc-muted mt-3">{t('booth.privacy')}</p>
    </Panel>
  );
}
