/**
 * AI-led course: "My startup brief and deck" - the learner's company, which the AI teacher, Pitch Studio, the
 * investor simulation and the voice practice all read. The brief is saved first; the deck is a PDF / PPTX upload,
 * pasted slide text or a Google Slides link, and only its TEXT is kept (Backend services/courseAgent/pitchDeck.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import {
  FUNDRAISING_GOALS, PitchProfile, PitchProject, STARTUP_STAGES, getPitchProject, removeDeck, savePitchProject, saveDeckText, uploadDeck,
} from '../../services/courseAgentService';
import { inputClass } from '../tools/courseMentor/CourseForm';

const TEXT_FIELDS = ['idea', 'problem', 'solution', 'market', 'traction', 'businessModel', 'ask'] as const;
const DECK_BYTES_MAX = 15 * 1024 * 1024;
const BUTTON = 'inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60';

export default function StartupWorkspace({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseAgent');
  const fileRef = useRef<HTMLInputElement>(null);
  const [project, setProject] = useState<PitchProject | null>(null);
  const [name, setName] = useState('');
  const [oneLiner, setOneLiner] = useState('');
  const [profile, setProfile] = useState<PitchProfile>({});
  const [slides, setSlides] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<'load' | 'save' | 'deck' | null>('load');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPitchProject(courseId)
      .then((p) => {
        if (!p) return;
        setProject(p);
        setName(p.startupName);
        setOneLiner(p.oneLiner ?? '');
        setProfile(p.profile ?? {});
      })
      .catch(() => setError(t('studio.error')))
      .finally(() => setBusy(null));
  }, [courseId, t]);

  const fail = (err: unknown) => {
    const data = (err as { response?: { data?: { code?: string; message?: string } } })?.response?.data;
    setError(data?.code ? t(`brief.errors.${data.code}`, { defaultValue: data.message ?? t('studio.error') }) : t('studio.error'));
  };

  const run = async (kind: 'save' | 'deck', action: () => Promise<PitchProject>) => {
    setBusy(kind);
    setError(null);
    setSaved(false);
    try {
      setProject(await action());
      if (kind === 'save') setSaved(true);
      else { setSlides(''); setLink(''); }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > DECK_BYTES_MAX) { setError(t('brief.errors.DECK_TOO_BIG')); return; }
    void run('deck', () => uploadDeck(courseId, file));
  };

  const set = (patch: PitchProfile) => { setSaved(false); setProfile({ ...profile, ...patch }); };

  return (
    <div className="space-y-6">
      <p className="text-sm text-cdc-muted">{t('brief.intro')}</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

      <section className="space-y-3 rounded-2xl border border-cdc-border bg-cdc-surface p-4">
        <h2 className="text-base font-extrabold">{t('brief.title')}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block text-sm font-semibold">
            {t('studio.startupName')}
            <input className={inputClass} value={name} maxLength={120} onChange={(e) => { setSaved(false); setName(e.target.value); }} />
          </label>
          <label className="block text-sm font-semibold">
            {t('brief.industry')}
            <input className={inputClass} value={profile.industry ?? ''} maxLength={120} onChange={(e) => set({ industry: e.target.value })} />
          </label>
          <label className="block text-sm font-semibold">
            {t('brief.stage')}
            <select className={inputClass} value={profile.stage ?? ''} onChange={(e) => set({ stage: (e.target.value || undefined) as PitchProfile['stage'] })}>
              <option value="">{t('brief.choose')}</option>
              {STARTUP_STAGES.map((s) => <option key={s} value={s}>{t(`brief.stages.${s}`)}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold">
            {t('brief.goal')}
            <select className={inputClass} value={profile.fundraisingGoal ?? ''} onChange={(e) => set({ fundraisingGoal: (e.target.value || undefined) as PitchProfile['fundraisingGoal'] })}>
              <option value="">{t('brief.choose')}</option>
              {FUNDRAISING_GOALS.map((g) => <option key={g} value={g}>{t(`brief.goals.${g}`)}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-sm font-semibold">
          {t('studio.oneLiner')}
          <input className={inputClass} value={oneLiner} maxLength={300} onChange={(e) => { setSaved(false); setOneLiner(e.target.value); }} />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {TEXT_FIELDS.map((f) => (
            <label key={f} className="block text-sm font-semibold">
              {t(`studio.${f}`)}
              <textarea className={inputClass} rows={3} maxLength={1500} value={profile[f] ?? ''} onChange={(e) => set({ [f]: e.target.value })} />
            </label>
          ))}
        </div>
        <button type="button" disabled={!name.trim() || busy !== null} className={BUTTON}
          onClick={() => void run('save', () => savePitchProject(courseId, { startupName: name.trim(), oneLiner: oneLiner.trim() || undefined, profile }))}>
          {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {saved ? t('studio.saved') : t('studio.saveProfile')}
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-cdc-border bg-cdc-surface p-4">
        <h2 className="text-base font-extrabold">{t('brief.deckTitle')}</h2>
        {!project ? (
          <p className="text-sm font-semibold text-cdc-muted">{t('studio.needProfile')}</p>
        ) : (
          <>
            {project.deckText && (
              <div className="space-y-2 rounded-xl border border-cdc-primary/30 bg-cdc-primary-soft/40 p-3">
                <p className="text-sm font-bold [overflow-wrap:anywhere]">{t('brief.deckSaved', { name: project.deckFileName ?? t('brief.pasted'), n: project.deckText.length })}</p>
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold">{t('brief.deckPreview')}</summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans">{project.deckText}</pre>
                </details>
                <button type="button" disabled={busy !== null} onClick={() => void run('deck', () => removeDeck(courseId))} className="cursor-pointer border-none bg-transparent p-0 text-xs font-bold text-red-600 underline">{t('brief.remove')}</button>
              </div>
            )}
            <label className="block text-sm font-semibold">
              {t('brief.upload')}
              <input ref={fileRef} type="file" accept=".pdf,.pptx" disabled={busy !== null} onChange={(e) => pickFile(e.target.files?.[0])} className="mt-1 block text-xs font-normal" />
            </label>
            {busy === 'deck' && <p role="status" className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t('brief.reading')}</p>}
            <label className="block text-sm font-semibold">
              {t('brief.paste')}
              <textarea className={inputClass} rows={5} maxLength={20000} value={slides} onChange={(e) => setSlides(e.target.value)} />
            </label>
            <button type="button" disabled={slides.trim().length < 80 || busy !== null} onClick={() => void run('deck', () => saveDeckText(courseId, { text: slides }))} className={BUTTON}>{t('brief.saveText')}</button>
            <label className="block text-sm font-semibold">
              {t('brief.link')}
              <input className={inputClass} type="url" value={link} maxLength={500} placeholder="https://docs.google.com/presentation/d/..." onChange={(e) => setLink(e.target.value)} />
            </label>
            <button type="button" disabled={!link.trim() || busy !== null} onClick={() => void run('deck', () => saveDeckText(courseId, { link: link.trim() }))} className={BUTTON}>{t('brief.readLink')}</button>
            <p className="text-xs text-cdc-muted">{t('brief.privacy')}</p>
          </>
        )}
      </section>
    </div>
  );
}
