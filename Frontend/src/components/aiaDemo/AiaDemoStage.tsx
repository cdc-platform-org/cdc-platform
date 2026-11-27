// The stage demo of Aia, CDC's "Lego architect": the calm top bar, the voice orb + subtitles on the
// left (5/12 of the width, about 40%), the live course canvas on the right (7/12); stacked on a
// phone. Voice goes through Azure Speech and the answers through Azure OpenAI only - no video
// avatar, so a presentation costs a few cents. All state lives in useAiaDemo.
import { useTranslation } from 'next-i18next';
import { useAiaDemo } from './useAiaDemo';
import AiaDemoHeader from './AiaDemoHeader';
import VoicePanel from './VoicePanel';
import LegoCanvas from './canvas/LegoCanvas';

export default function AiaDemoStage() {
  const { t } = useTranslation('aiaDemo');
  const demo = useAiaDemo();

  return (
    <>
      <AiaDemoHeader
        language={demo.language}
        onLanguage={demo.setLanguage}
        soundOn={demo.soundOn}
        onToggleSound={demo.toggleSound}
        onReset={demo.reset}
        usage={demo.usage}
        fallbackUsed={demo.fallbackUsed}
        onUsageOpen={demo.refreshUsage}
      />
      <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <h1 className="sr-only">{t('pageTitle')}</h1>
        <div data-testid="aia-demo-stage" data-phase={demo.phase} data-language={demo.language} className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="lg:sticky lg:top-24 lg:col-span-5">
            <VoicePanel
              phase={demo.phase}
              levelRef={demo.levelRef}
              lines={demo.lines}
              lineLanguage={demo.lineLanguage}
              notice={demo.notice}
              onScene={(scene) => void demo.runScene(scene)}
              onSend={(text) => void demo.send(text)}
              onMic={() => void (demo.phase === 'listening' ? demo.stopListening() : demo.startListening())}
              onInterrupt={demo.interrupt}
            />
          </div>
          <div className="min-w-0 lg:col-span-7">
            <LegoCanvas canvas={demo.canvas} onAskModule={demo.askModule} />
          </div>
        </div>
      </main>
    </>
  );
}
