/**
 * The homepage study-group onboarding dialog: a portal on <body> (the sticky site header has its own stacking level),
 * page scroll locked while open, Tab kept inside, Esc / backdrop / close button close it and focus returns to the
 * opener. Focus moves to the step heading on every step so screen readers announce it. Bottom sheet on phones,
 * centred card from `sm` up. The steps themselves are in StudyGroupSteps.tsx; state and navigation in StudyGroupSection.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'next-i18next';
import { ArrowLeft, X } from 'lucide-react';
import { BenefitsStep, RoleStep, RulesStep, STEP_TITLE_ID, StudentStep } from './StudyGroupSteps';
import type { StudyGroupStep } from './roles';

interface Props {
  step: StudyGroupStep;
  onStep: (step: StudyGroupStep) => void;
  onClose: () => void;
  aiaHref: string;
  signedIn: boolean;
  onCreate: (role: 'teacher' | 'parent') => void;
  code: string;
  onCode: (value: string) => void;
  joining: boolean;
  joinError: string | null;
  onJoin: () => void;
}

const BACK: Partial<Record<StudyGroupStep, StudyGroupStep>> = {
  teacher: 'role', parent: 'role', student: 'role', 'rules-teacher': 'teacher', 'rules-parent': 'parent',
};
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function StudyGroupDialog(props: Props) {
  const { step, onStep, onClose } = props;
  const { t } = useTranslation('studyGroups');
  const dialogRef = useRef<HTMLDivElement>(null);
  const pressedOnBackdrop = useRef(false);
  // The consent box survives going back to the benefits page and forward again, not a reopened dialog.
  const [agreed, setAgreed] = useState(false);
  const back = BACK[step];

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const { overflow, paddingRight } = document.body.style;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`; // no layout jump when the scrollbar disappears
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [onClose]);

  // Announce each step: focus its heading (rendered by the step) and start at the top of the scrollable panel.
  useEffect(() => {
    dialogRef.current?.scrollTo?.({ top: 0 });
    document.getElementById(STEP_TITLE_ID)?.focus({ preventScroll: true });
  }, [step]);

  const body = (() => {
    switch (step) {
      case 'role': return <RoleStep aiaHref={props.aiaHref} onPick={(role) => onStep(role)} />;
      case 'teacher': return <BenefitsStep role="teacher" onNext={() => onStep('rules-teacher')} />;
      case 'parent': return <BenefitsStep role="parent" onNext={() => onStep('rules-parent')} />;
      case 'rules-teacher':
      case 'rules-parent': {
        const role = step === 'rules-parent' ? 'parent' : 'teacher';
        return <RulesStep role={role} agreed={agreed} onAgree={setAgreed} onCreate={() => props.onCreate(role)} signedIn={props.signedIn} />;
      }
      case 'student': return <StudentStep code={props.code} onCode={props.onCode} joining={props.joining} error={props.joinError} onJoin={props.onJoin} signedIn={props.signedIn} />;
    }
  })();

  const iconButton = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-cdc-border bg-cdc-surface text-cdc-ink transition-colors hover:bg-cdc-primary-soft cursor-pointer';

  return createPortal(
    // Backdrop closes only when the press also started on it: selecting text in the panel and releasing over the
    // backdrop sends the click to the backdrop, and must not close the dialog (and lose a ticked consent box).
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" data-testid="study-group-dialog"
      onMouseDown={(e) => { pressedOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOnBackdrop.current && e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={STEP_TITLE_ID}
        className="relative max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-cdc-border bg-cdc-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 text-cdc-ink shadow-2xl sm:max-w-2xl sm:rounded-2xl sm:px-8 sm:pb-8 sm:pt-6">
        <div className="sticky top-0 z-10 -mx-5 mb-3 flex items-center justify-between bg-cdc-surface/95 px-5 py-1 backdrop-blur sm:-mx-8 sm:px-8">
          {back
            ? <button type="button" onClick={() => onStep(back)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-bold text-cdc-muted transition-colors hover:text-cdc-ink cursor-pointer" data-testid="study-group-back">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('dialog.back')}
              </button>
            : <span className="text-xs font-bold uppercase tracking-widest text-cdc-primary-ink">{t('dialog.label')}</span>}
          <button type="button" onClick={onClose} className={iconButton} aria-label={t('dialog.close')} data-testid="study-group-close"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        {body}
      </div>
    </div>,
    document.body,
  );
}
