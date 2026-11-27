// The stage demo of Aia, CDC's "Lego architect": voice orb + subtitles on the left
// (40%), the live course canvas on the right (60%); stacked on a phone. Voice goes
// through Azure Speech and the answers through Azure OpenAI only - no video avatar,
// so a presentation costs a few cents. All state lives in useAiaDemo.
import { useTranslation } from 'next-i18next';
import { useAiaDemo } from './useAiaDemo';
import VoicePanel from './VoicePanel';
import LegoCanvas from './canvas/LegoCanvas';

export default function AiaDemoStage() {
  const { t } = useTranslation('aiaDemo');
  const demo = useAiaDemo();

  return (
    <div data-testid="aia-demo-stage" data-phase={demo.phase} className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
      <h1 className="sr-only">{t('pageTitle')}</h1>
      <div className="lg:sticky lg:top-4">
        <VoicePanel
          phase={demo.phase}
          levelRef={demo.levelRef}
          lines={demo.lines}
          notice={demo.notice}
          usage={demo.usage}
          fallbackUsed={demo.fallbackUsed}
          onScene={(scene) => void demo.runScene(scene)}
          onSend={(text) => void demo.send(text)}
          onMic={() => void (demo.phase === 'listening' ? demo.stopListening() : demo.startListening())}
          onInterrupt={demo.interrupt}
          onReset={demo.reset}
          onUsageOpen={demo.refreshUsage}
        />
      </div>
      <LegoCanvas canvas={demo.canvas} onAskModule={demo.askModule} />
    </div>
  );
}
