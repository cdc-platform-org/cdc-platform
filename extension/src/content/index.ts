/**
 * Content script for Office on the web (hosts in public/manifest.json). Runs in every frame:
 * tells the background whether this frame hosts the editor (detect.ts), mounts the corner
 * help button where the learner works, and plays lessons / "Show me" steps on request.
 * Engine: ../engine/player.ts. Practice: ./practicePanel.ts. Chat: ./chatWidget.ts.
 */
import { getLesson } from '../lessons';
import type { Lang, LessonStep } from '../lessons/types';
import { Player } from '../engine/player';
import { send, type Msg, type PageContext } from '../shared/messages';
import { getSettings, markProgress, type Settings } from '../shared/storage';
import { readFormulaBar, readNameBox, readVisibleError } from '../practice/excelDom';
import { mountChatWidget } from './chatWidget';
import { detectApp, embedsOfficeFrame, hasRibbon } from './detect';
import { openPractice } from './practicePanel';

const isTop = window === window.top;
let settings: Settings;
let player: Player | null = null;
let widgetMounted = false;

function app() {
  return detectApp(location.href, document.title);
}

function context(): PageContext {
  const a = app();
  return {
    app: a,
    selectedCell: a === 'excel' ? readNameBox() : null,
    formulaBarText: a === 'excel' ? readFormulaBar() : null,
    visibleError: a === 'excel' ? readVisibleError() : null,
  };
}

function play(steps: LessonStep[], lang: Lang, onFinish?: (completed: boolean) => void) {
  player?.stop();
  player = new Player({
    steps,
    lang,
    voice: settings.voice,
    onAudio: (url) => void send({ type: 'playAudio', url }),
    onFinish: (completed) => {
      player = null;
      onFinish?.(completed);
    },
  });
  player.start();
}

function startLesson(id: string, lang: Lang): boolean {
  const lesson = getLesson(id);
  if (!lesson) return false;
  play(lesson.steps, lang, (completed) => {
    if (!completed) return;
    void markProgress(lesson.id, { stepsDone: true });
    openPractice(lesson, lang, (steps, onDone) => play(steps, lang, () => onDone()));
  });
  return true;
}

/** The corner button belongs in the frame the learner works in — not in the shell around it. */
// The top page waits a couple of seconds first: the editor iframe is often added after load.
function maybeMountWidget(settled: boolean) {
  if (widgetMounted) return;
  const editorHere = hasRibbon();
  if ((isTop && settled && !embedsOfficeFrame()) || editorHere) {
    widgetMounted = true;
    mountChatWidget({
      lang: () => settings.lang,
      context,
      playSteps: (steps) => play(steps, settings.lang),
    });
  }
}

function hello() {
  void send({ type: 'frameHello', appFrame: hasRibbon(), app: app() }).catch(() => {});
}

async function main() {
  settings = await getSettings();
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) void getSettings().then((s) => (settings = s));
  });

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
    if (msg.type === 'startLesson') reply({ ok: startLesson(msg.lessonId, msg.lang) });
    else if (msg.type === 'playSteps') {
      play(msg.steps, msg.lang);
      reply({ ok: true });
    } else if (msg.type === 'getContext') reply(context());
    return false;
  });

  hello();
  maybeMountWidget(false);
  // Office builds its UI after load; re-announce once the ribbon appears (cheap, stops after 30 s).
  let tries = 0;
  const iv = setInterval(() => {
    tries++;
    maybeMountWidget(tries >= 2);
    if (hasRibbon() || tries > 30) {
      hello();
      clearInterval(iv);
    }
  }, 1000);
}

void main();
