/**
 * The Audio & Karaoke Studio workspace: a mode switch (Editor / Stem mixer / Karaoke / Vocal Booth) over the shared state.
 * The editor's and the mixer's state live here, so switching mode keeps your work; whatever is playing is paused when you leave
 * its mode. Everything runs in this tab. Each mode's screen is in its own file; this one is only the frame.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import AudioStudio from './AudioStudio';
import { useAudioStudio } from './hooks/useAudioStudio';
import { useStemStudio } from './hooks/useStemStudio';
import StemLoader from './stems/StemLoader';
import StemMixerPanel from './stems/StemMixerPanel';
import { Choice } from './ui';

type Mode = 'edit' | 'stems';

export default function StudioWorkspace() {
  const { t } = useTranslation('audioStudioPro');
  const editor = useAudioStudio();
  const stems = useStemStudio();
  const [mode, setMode] = useState<Mode>('edit');

  const changeMode = (next: Mode) => {
    // Only one thing may make sound at a time.
    if (mode === 'edit' && editor.playing) void editor.togglePlay();
    if (mode === 'stems' && stems.playing) stems.togglePlay();
    setMode(next);
  };

  return (
    <div>
      <div className="mb-5">
        <Choice<Mode>
          ariaLabel={t('modes.label')}
          testId="studio-mode"
          value={mode}
          onChange={changeMode}
          options={[{ key: 'edit', label: t('modes.edit') }, { key: 'stems', label: t('modes.stems') }]}
        />
      </div>
      {mode === 'edit' && <AudioStudio studio={editor} />}
      {mode === 'stems' && (stems.status === 'empty' || stems.status === 'loading' ? <StemLoader stems={stems} /> : <StemMixerPanel stems={stems} baseName={stems.songName} />)}
    </div>
  );
}
