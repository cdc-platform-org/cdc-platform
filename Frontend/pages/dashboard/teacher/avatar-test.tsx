import { useState } from 'react';
import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Loader2, Square, Video } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../../src/components/seo/SEOHead';
import ToolShell, { ToolPageHeader, toolPrimaryButton, toolSecondaryButton } from '../../../src/components/tools/ToolShell';
import LiveAvatar from '../../../src/components/liveAvatar/LiveAvatar';
import { AvatarMode, useLiveAvatar } from '../../../src/components/liveAvatar/useLiveAvatar';
import { useAuth } from '../../../src/context/AuthContext';
import { AvatarLang } from '../../../src/services/liveAvatarService';

// ============================================================
// Closed-test page for the Simli live video avatar (Backend routes/liveAvatar.ts).
// Admin tier only — Simli and Azure Speech both bill per use. The backend is
// the real gate; the check below only avoids showing a broken page.
// ============================================================

const MAX_CHARS = 1500;

function AvatarTestContent() {
  const { t, i18n } = useTranslation('liveAvatar');
  const { user } = useAuth();
  const allowed = user?.adminRole === 'SUPER_ADMIN' || user?.adminRole === 'MANAGER';

  const [mode, setMode] = useState<AvatarMode>('video');
  const [lang, setLang] = useState<AvatarLang>(i18n.language === 'en' ? 'en' : 'ka');
  const [text, setText] = useState(() => t('defaultText'));
  const [sending, setSending] = useState(false);
  const avatar = useLiveAvatar(mode);

  const onSpeak = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await avatar.speak(text.trim(), lang);
    } finally {
      setSending(false);
    }
  };

  if (!allowed) {
    return (
      <ToolShell backHref="/dashboard">
        <p className="text-sm text-cdc-muted">{t('adminOnly')}</p>
      </ToolShell>
    );
  }

  return (
    <ToolShell backHref="/dashboard">
      <ToolPageHeader icon={Video} accent="indigo" title={t('pageTitle')} subtitle={t('pageSubtitle')} />

      <div className="grid gap-8 md:grid-cols-2">
        <LiveAvatar
          videoRef={avatar.videoRef}
          audioRef={avatar.audioRef}
          status={avatar.status}
          posterUrl={avatar.posterUrl}
          statusLabel={t(`status.${avatar.status}`)}
          placeholderLabel={t('placeholder')}
          name={t('avatarName')}
        />

        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-wrap gap-2" aria-label={t('modeLabel')}>
            {(['video', 'light'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={mode === m ? toolPrimaryButton : toolSecondaryButton}
              >
                {t(m === 'video' ? 'modeVideo' : 'modeLight')}
              </button>
            ))}
          </fieldset>

          {avatar.error === 'video' && <p className="text-sm text-amber-600" role="alert">{t('errorVideo')}</p>}
          {avatar.error === 'speech' && <p className="text-sm text-red-600" role="alert">{t('errorSpeech')}</p>}

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
            {t('languageLabel')}
            <select value={lang} onChange={(e) => setLang(e.target.value as AvatarLang)} className="rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2.5 text-sm font-normal">
              <option value="ka">{t('langKa')}</option>
              <option value="en">{t('langEn')}</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
            {t('textLabel')}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
              rows={6}
              placeholder={t('textPlaceholder')}
              className="rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2.5 text-sm font-normal leading-relaxed"
            />
            <span className="text-xs font-normal text-cdc-muted">{text.length} / {MAX_CHARS}</span>
          </label>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onSpeak} disabled={sending || !text.trim()} className={toolPrimaryButton}>
              {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('speak')}
            </button>
            <button type="button" onClick={avatar.stopSpeaking} className={toolSecondaryButton}>
              <Square className="h-4 w-4" aria-hidden="true" />
              {t('stop')}
            </button>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}

export default function AvatarTestPage() {
  const { t } = useTranslation('liveAvatar');
  return (
    <>
      <SEOHead title={t('pageTitle')} description={t('pageSubtitle')} noIndex />
      <ProtectedRoute>
        <ToolErrorBoundary>
          <AvatarTestContent />
        </ToolErrorBoundary>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'liveAvatar'])) },
});
