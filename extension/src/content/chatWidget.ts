/**
 * Always-visible corner help button + mini chat on the Office page.
 * Sends {app, selectedCell, formulaBarText, visibleError, question, lang} through the
 * background worker (shared/messages.ts 'chat'); answers with "Show me" steps are played by
 * the same guidance engine. Model/user text is rendered with textContent only; source links are
 * Microsoft Learn URLs only (checked in chat/client.ts toResponse). Thumbs up/down -> 'rate'.
 */
import { ExternalLink, GraduationCap, LibraryBig, Pointer, Send, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide';
import type { ChatResponse } from '../chat/types';
import type { Lang, LessonStep } from '../lessons/types';
import { tr } from '../shared/i18n';
import { send, type ChatResult, type PageContext } from '../shared/messages';
import { getOverlay, h, icon } from '../engine/overlay';

export interface ChatWidgetDeps {
  lang: () => Lang;
  context: () => PageContext;
  playSteps: (steps: LessonStep[]) => void;
}

export function mountChatWidget(deps: ChatWidgetDeps): void {
  const ov = getOverlay();
  let panel: HTMLElement | null = null;
  const fab = h(
    'button',
    { class: 'fab', type: 'button', title: tr('askTutor', deps.lang()), 'aria-label': tr('askTutor', deps.lang()), onclick: () => (panel ? closePanel() : openPanel()) },
    icon(GraduationCap),
  );
  ov.layer.append(fab);

  function closePanel() {
    panel?.remove();
    panel = null;
  }

  function openPanel() {
    const lang = deps.lang();
    const msgs = h('div', { class: 'msgs', 'aria-live': 'polite' });
    const input = h('input', { type: 'text', placeholder: tr('askPlaceholder', lang), 'aria-label': tr('askTutor', lang), maxlength: '600' });
    const note = h('div', { class: 'note' });

    const add = (who: 'me' | 'bot', text: string, res?: ChatResponse) => {
      const m = h('div', { class: `msg ${who}` }, text);
      if (res?.showMe?.length) {
        const steps: LessonStep[] = res.showMe;
        m.append(h('br'), h('button', { class: 'btn', type: 'button', onclick: () => deps.playSteps(steps) }, icon(Pointer), tr('showMe', lang)));
      }
      if (res?.sources?.length) {
        const box = h('div', { class: 'sources' }, `${tr('sources', lang)}: `);
        for (const src of res.sources) box.append(h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.title, icon(ExternalLink)));
        m.append(box);
      }
      if (res?.logId) {
        const logId = res.logId;
        const row = h('div', { class: 'rate' });
        const rate = (rating: 1 | -1) => {
          row.textContent = tr('thanks', lang);
          void send({ type: 'rate', logId, rating }).catch(() => {});
        };
        row.append(
          h('button', { class: 'btn icon', type: 'button', title: tr('helpful', lang), 'aria-label': tr('helpful', lang), onclick: () => rate(1) }, icon(ThumbsUp)),
          h('button', { class: 'btn icon', type: 'button', title: tr('notHelpful', lang), 'aria-label': tr('notHelpful', lang), onclick: () => rate(-1) }, icon(ThumbsDown)),
        );
        m.append(row);
      }
      msgs.append(m);
      msgs.scrollTop = msgs.scrollHeight;
      return m;
    };

    const ask = async (e: Event) => {
      e.preventDefault();
      const question = input.value.trim();
      if (question.length < 2) return;
      input.value = '';
      add('me', question);
      const pending = add('bot', tr('thinking', lang));
      const ctx = deps.context();
      let res: ChatResult;
      try {
        res = await send<ChatResult>({ type: 'chat', request: { ...ctx, question, lang } });
      } catch {
        res = { ok: false, error: 'network' };
      }
      pending.remove();
      if (res.ok) {
        add('bot', res.response.answer, res.response);
        note.textContent = res.response.mock ? tr('mockNote', lang) : '';
      } else add('bot', res.error === 'limit' ? tr('limitReached', lang) : res.error === 'auth' ? tr('authError', lang) : tr('chatError', lang));
    };

    panel = h(
      'section',
      { class: 'chat', role: 'dialog', 'aria-label': tr('askTutor', lang) },
      h(
        'header',
        {},
        icon(Sparkles),
        h('span', { class: 'grow', style: 'flex:1' }, tr('askTutor', lang)),
        h('button', { class: 'btn icon', type: 'button', title: tr('openLessons', lang), 'aria-label': tr('openLessons', lang), onclick: () => void send({ type: 'openSidePanel' }) }, icon(LibraryBig)),
        h('button', { class: 'btn icon', type: 'button', title: tr('close', lang), 'aria-label': tr('close', lang), onclick: closePanel }, icon(X)),
      ),
      msgs,
      note,
      h('form', { onsubmit: (e) => void ask(e) }, input, h('button', { class: 'btn primary icon', type: 'submit', 'aria-label': tr('askTutor', lang) }, icon(Send))),
    );
    ov.layer.append(panel);
    input.focus();
  }
}
