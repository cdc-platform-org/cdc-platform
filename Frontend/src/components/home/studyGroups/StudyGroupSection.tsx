/**
 * Homepage featured block "Create a study group and run it with Aia" (the group tool, Course Mentor): headline, four
 * value points ('drill' = the Mastery Drill on weak topics, then the final exam under the Focus Guard) and a "Who are
 * you?" picker. Teacher / parent / student open StudyGroupDialog on their step; the self-learner tile links straight
 * to Aia (aiaLink, same target as the hero). This file owns the dialog state, the sign-in hand-off (AuthModal) and the
 * join request; steps live in StudyGroupSteps.tsx, routes and code rules in links.ts, roles in roles.ts.
 * The About page keeps its own MentorSection (src/components/about/ecosystem) unchanged.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, KeyRound, Plus, UsersRound } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useAuthModal } from '../../../context/AuthModalContext';
import { joinMentorCourse } from '../../../services/courseMentorService';
import { aiaLink } from '../../../utils/aiaHosts';
import StudyGroupDialog from './StudyGroupDialog';
import { RoleTileBody } from './StudyGroupSteps';
import { clearPendingIntent, CREATE_GROUP_HREF, joinErrorKey, learnCourseHref, learnWithCodeHref, normalizeClassCode, savePendingIntent, takePendingIntent } from './links';
import type { PendingIntent } from './links';
import { ROLES } from './roles';
import type { StudyGroupStep } from './roles';

const POINTS = ['progress', 'plan', 'drill', 'free'] as const;
/** sessionStorage, or null where it is missing or blocked (private mode, storage disabled). */
const sessionStore = (): Storage | null => {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
};
const nightTile = 'flex w-full items-center gap-3 rounded-xl border border-white/15 bg-white/[0.06] p-4 text-left no-underline transition-colors hover:border-white/35 hover:bg-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 cursor-pointer';

export default function StudyGroupSection() {
  const { t } = useTranslation('studyGroups');
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { openAuthModal, isOpen: signInOpen } = useAuthModal();
  const awaitingSignIn = useRef(false);
  const [step, setStep] = useState<StudyGroupStep | null>(null);
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const aiaHref = aiaLink('/aia'); // the Aia domain when configured, else the in-site page (same as HeroSection)
  const close = useCallback(() => setStep(null), []);
  const openAt = (next: StudyGroupStep) => { setJoinError(null); setStep(next); };

  // Back from a Facebook / GitHub sign-in (a full-page redirect that drops AuthModal's onSuccess): reopen the dialog
  // once where the visitor left off - the rules step (tick again, then create) or the student step with the code
  // filled in. It never navigates by itself, so an entry left by a sign-in that was abandoned stays harmless.
  useEffect(() => {
    if (!isAuthenticated) return;
    const pending = takePendingIntent(sessionStore());
    if (!pending) return;
    setJoinError(null);
    if (pending.intent === 'create') { setStep(pending.role === 'parent' ? 'rules-parent' : 'rules-teacher'); return; }
    setCode(pending.code);
    setStep('student');
  }, [isAuthenticated]);

  // The sign-in window closed without a sign-in (dismissed, or "Register", which has its own redirectPath): forget the
  // saved intent so it cannot reopen the dialog later. A Facebook / GitHub link leaves the page with the window open,
  // so this does not run for them.
  useEffect(() => {
    if (signInOpen || !awaitingSignIn.current) return;
    awaitingSignIn.current = false;
    if (!isAuthenticated) clearPendingIntent(sessionStore());
  }, [signInOpen, isAuthenticated]);

  // The same request as the student page's join form; success opens the group's lesson list.
  const join = async (value: string) => {
    setJoining(true);
    setJoinError(null);
    let courseId: string;
    try {
      ({ courseId } = await joinMentorCourse(value));
    } catch (err) {
      setJoinError(t(joinErrorKey(err)));
      setJoining(false);
      return;
    }
    // "Joining" stays on until the course page replaces this one; a cancelled navigation (another link clicked) frees the button.
    router.push(learnCourseHref(courseId)).then((done) => { if (!done) setJoining(false); }, () => setJoining(false));
  };

  // Signed out: sign in first. Email / Google come back through onSuccess (in memory); "Register" leaves for the full
  // wizard, so redirectPath brings the new account to the right page; Facebook / GitHub are resumed by the effect above.
  const signInThen = (pending: PendingIntent, redirectPath: string, resume: () => void) => {
    savePendingIntent(pending, sessionStore());
    awaitingSignIn.current = true;
    setStep(null);
    openAuthModal({
      message: t('dialog.authMessage'),
      onSuccess: () => { clearPendingIntent(sessionStore()); resume(); },
      redirectPath,
    });
  };

  const onJoin = () => {
    const value = normalizeClassCode(code); // the Backend reads it the same way; StudentStep only submits a plausible code
    if (isAuthenticated) { void join(value); return; }
    signInThen({ intent: 'join', code: value }, learnWithCodeHref(value), () => { setStep('student'); void join(value); });
  };

  // Teacher and parent both create a group (a parent leads a family group); the rules were acknowledged in the dialog.
  const onCreate = () => {
    if (isAuthenticated) { void router.push(CREATE_GROUP_HREF); return; }
    signInThen({ intent: 'create', role: step === 'rules-parent' ? 'parent' : 'teacher' }, CREATE_GROUP_HREF, () => { void router.push(CREATE_GROUP_HREF); });
  };

  return (
    <section id="study-groups" aria-labelledby="study-groups-title" className="max-w-7xl mx-auto pt-16 sm:pt-24">
      <div data-reveal className="cdc-aurora relative overflow-hidden rounded-[1.5rem] px-5 py-9 shadow-card-hover sm:px-10 sm:py-12 lg:px-14 lg:py-14">
        <div className="cdc-aurora-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative grid items-center gap-9 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
          <div>
            <span className="cdc-glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold text-cyan-100 sm:text-sm">
              <UsersRound className="h-4 w-4" aria-hidden="true" />{t('section.eyebrow')}
            </span>
            {/* Inline line-height: Georgian descenders clip below ~1.2 (same rule as SectionHeader). */}
            <h2 id="study-groups-title" style={{ lineHeight: 1.25 }} className="mt-5 text-[1.65rem] font-extrabold tracking-tight text-white sm:text-4xl lg:text-[2.6rem]">{t('section.title')}</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-white/75 sm:text-base">{t('section.subtitle')}</p>
            <ul className="mt-6 grid list-none gap-3 p-0">
              {POINTS.map((key) => <li key={key} className="flex gap-3 text-sm leading-relaxed text-white/90 sm:text-base">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />{t(`section.points.${key}`)}
              </li>)}
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button type="button" onClick={() => openAt('role')} className="vip-btn-primary cursor-pointer" data-testid="study-group-cta">
                <Plus className="h-4 w-4" aria-hidden="true" />{t('section.create')}
              </button>
              <button type="button" onClick={() => openAt('student')} data-testid="study-group-have-code"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/15 cursor-pointer">
                <KeyRound className="h-4 w-4" aria-hidden="true" />{t('section.haveCode')}
              </button>
            </div>
          </div>
          <div className="cdc-glass rounded-2xl p-4 sm:p-6">
            <h3 className="text-lg font-extrabold text-white sm:text-xl">{t('section.whoTitle')}</h3>
            <p className="mt-1 text-sm leading-relaxed text-white/70">{t('section.whoHint')}</p>
            {/* Two columns only while the panel spans the band (md); beside the copy (lg+) two tiles would break Georgian words mid-word. */}
            <ul className="m-0 mt-5 grid list-none gap-3 p-0 md:grid-cols-2 lg:grid-cols-1">
              {ROLES.map(({ key, Icon }) => <li key={key}>
                {key === 'self'
                  ? <Link href={aiaHref} className={nightTile} data-testid="study-group-tile-self"><RoleTileBody role={key} Icon={Icon} tone="night" /></Link>
                  : <button type="button" onClick={() => openAt(key)} className={nightTile} data-testid={`study-group-tile-${key}`}><RoleTileBody role={key} Icon={Icon} tone="night" /></button>}
              </li>)}
            </ul>
          </div>
        </div>
      </div>
      {step && <StudyGroupDialog step={step} onStep={openAt} onClose={close} aiaHref={aiaHref} signedIn={isAuthenticated} onCreate={onCreate}
        code={code} onCode={(value) => { setCode(value); setJoinError(null); }} joining={joining} joinError={joinError} onJoin={onJoin} />}
    </section>
  );
}
