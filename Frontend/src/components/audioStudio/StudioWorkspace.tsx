/**
 * The Audio & Karaoke Studio workspace: a mode switch (Editor / Stem mixer / Karaoke / Vocal Booth) over the shared state.
 * The editor's and the mixer's state live here, so switching mode keeps your work; whatever is playing is paused when you leave
 * its mode. Everything runs in this tab. Each mode's screen is in its own file; this one is only the frame.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import AudioStudio from './AudioStudio';
import { useAudioStudio } from './hooks/useAudioStudio';
import { useAiCapabilities } from './hooks/useAiCapabilities';
import { useAiStems } from './hooks/useAiStems';
import { useKaraoke } from './hooks/useKaraoke';
import { useStemStudio } from './hooks/useStemStudio';
import { useVocalBooth } from './hooks/useVocalBooth';
import VocalBoothPanel from './booth/VocalBoothPanel';
import KaraokePanel from './karaoke/KaraokePanel';
import AiStemsPanel from './stems/AiStemsPanel';
import StemLoader from './stems/StemLoader';
import StemMixerPanel from './stems/StemMixerPanel';
import { Choice } from './ui';

type Mode = 'edit' | 'stems' | 'karaoke' | 'booth';

export default function StudioWorkspace() {
  const { t } = useTranslation('audioStudioPro');
  const editor = useAudioStudio();
  const stems = useStemStudio();
  const booth = useVocalBooth(stems);
  const karaoke = useKaraoke(stems);
  const capabilities = useAiCapabilities();
  const aiStems = useAiStems(stems, capabilities);
  const [mode, setMode] = useState<Mode>('edit');

  const changeMode = (next: Mode) => {
    // Only one thing may make sound at a time.
    if (mode === 'edit' && editor.playing) void editor.togglePlay();
    if ((mode === 'stems' || mode === 'karaoke') && stems.playing) stems.togglePlay();
    if (mode === 'karaoke' && karaoke.tapMode !== 'off') karaoke.cancelTapping();
    if (mode === 'booth') booth.stopAll();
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
          options={[{ key: 'edit', label: t('modes.edit') }, { key: 'stems', label: t('modes.stems') }, { key: 'karaoke', label: t('modes.karaoke') }, { key: 'booth', label: t('modes.booth') }]}
        />
      </div>
      {mode === 'edit' && <AudioStudio studio={editor} />}
      {mode === 'karaoke' && <KaraokePanel stems={stems} karaoke={karaoke} capabilities={capabilities} />}
      {mode === 'booth' && <VocalBoothPanel stems={stems} booth={booth} />}
      {mode === 'stems' && (stems.status === 'empty' || stems.status === 'loading' ? <StemLoader stems={stems} aiPanel={<AiStemsPanel ai={aiStems} capabilities={capabilities} stems={stems} />} /> : <StemMixerPanel stems={stems} baseName={stems.songName} />)}
    </div>
  );
}
