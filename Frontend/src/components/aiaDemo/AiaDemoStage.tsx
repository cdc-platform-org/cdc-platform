// The stage demo of Aia, CDC's "Lego architect": the glass top bar, the "now playing" card with the
// voice orb + subtitles on the left (5/12 of the width, about 40%, sticky), the live course canvas on
// the right as a playlist (7/12); stacked on a phone. Voice goes through Azure Speech and the answers through Azure OpenAI only - no video
// avatar, so a presentation costs a few cents. All state lives in useAiaDemo.
import { useTranslation } from 'next-i18next';
import { useAiaDemo } from './useAiaDemo';
import AiaDemoHeader from './AiaDemoHeader';
import ConfirmDialog from './ConfirmDialog';
import VoicePanel from './VoicePanel';
import LegoCanvas from './canvas/LegoCanvas';

export default function AiaDemoStage() {
  const { t } = useTranslation('aiaDemo');
  const demo = useAiaDemo();

  return (
    <>
      <AiaDemoHeader
        language={demo.language}
        onLanguage={demo.requestLanguage}
        soundOn={demo.soundOn}
        onToggleSound={demo.toggleSound}
        onReset={demo.requestReset}
        usage={demo.usage}
        fallbackUsed={demo.fallbackUsed}
        onUsageOpen={demo.refreshUsage}
      />
      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="sr-only">{t('pageTitle')}</h1>
        <div data-testid="aia-demo-stage" data-phase={demo.phase} data-language={demo.language} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
          {/* Pinned while the course scrolls - but only on a screen tall enough to show the whole card (about 880px+);
              on a short laptop screen it would hide the input below the fold, so there it scrolls with the page. */}
          <div className="lg:top-20 lg:col-span-5 lg:[@media(min-height:880px)]:sticky">
            <VoicePanel
              phase={demo.phase}
              levelRef={demo.levelRef}
              lines={demo.lines}
              lineLanguage={demo.lineLanguage}
              notice={demo.notice}
              effort={demo.effort}
              onScene={(scene) => void demo.runScene(scene)}
              onSend={(text) => void demo.send(text)}
              onMic={() => void (demo.phase === 'listening' ? demo.stopListening() : demo.startListening())}
              onInterrupt={demo.interrupt}
            />
          </div>
          <div className="min-w-0 lg:col-span-7">
            <LegoCanvas
              canvas={demo.canvas}
              plan={demo.plan}
              onAskModule={demo.askModule}
              onToggleModule={demo.toggleModule}
              onLoadHistory={demo.loadModuleHistory}
              onPause={demo.pausePlan}
              onResume={demo.resumePlan}
              onNewDiagnostic={demo.requestNewDiagnostic}
            />
          </div>
        </div>
      </main>
      {demo.pending && (
        // Anything that would replace the saved plan waits here for a "yes"; the plan is archived only after it.
        <ConfirmDialog
          title={t('confirm.title')}
          body={t(`confirm.${demo.pending.kind}`)}
          confirmLabel={t('confirm.yes')}
          cancelLabel={t('confirm.no')}
          busy={demo.archiving}
          onConfirm={() => void demo.confirmPending()}
          onCancel={demo.cancelPending}
        />
      )}
    </>
  );
}
