/**
 * The steps inside StudyGroupDialog: role picker, the teacher / parent "why it helps" pages, the group rules with the
 * consent checkbox (shown before a group is created), and the student page with the class-code form.
 * Navigation and the join request live in StudyGroupSection; copy in public/locales/<lang>/studyGroups.json.
 */
import type { ButtonHTMLAttributes, FormEvent, ReactNode } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight, ArrowUpRight, Bot, CheckCircle2, Info, KeyRound, LineChart, Loader2, ShieldCheck, Target, TrendingUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { isPlausibleClassCode, LEARN_HREF, TERMS_HREF } from './links';
import { ROLES } from './roles';
import type { StudyGroupRole } from './roles';

export const STEP_TITLE_ID = 'study-group-step-title';

/** Step heading: the dialog is labelled by it and moves focus to it on every step change (tabIndex -1). */
function StepTitle({ title, intro }: { title: string; intro?: string }) {
  return <header className="mb-5">
    <h2 id={STEP_TITLE_ID} tabIndex={-1} style={{ lineHeight: 1.3 }} className="text-xl font-extrabold text-cdc-ink outline-none sm:text-2xl">{title}</h2>
    {intro && <p className="mt-2 text-sm leading-relaxed text-cdc-muted">{intro}</p>}
  </header>;
}

/** Role tile body, shared by the dialog (light) and the homepage band (dark, tone="night"). */
export function RoleTileBody({ role, Icon, tone = 'light' }: { role: StudyGroupRole; Icon: LucideIcon; tone?: 'light' | 'night' }) {
  const { t } = useTranslation('studyGroups');
  const night = tone === 'night';
  return <>
    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${night ? 'bg-white/10 text-cyan-200' : 'bg-cdc-primary-soft text-cdc-primary-ink'}`}>
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
    <span className="min-w-0 flex-1">
      <span className={`block text-sm font-extrabold sm:text-base ${night ? 'text-white' : 'text-cdc-ink'}`} style={{ lineHeight: 1.35 }}>{t(`roles.${role}.label`)}</span>
      <span className={`mt-1 block text-xs leading-relaxed ${night ? 'text-white/70' : 'text-cdc-muted'}`}>{t(`roles.${role}.hint`)}</span>
    </span>
    {role === 'self'
      ? <ArrowUpRight className={`h-4 w-4 shrink-0 ${night ? 'text-white/70' : 'text-cdc-muted'}`} aria-hidden="true" />
      : <ArrowRight className={`h-4 w-4 shrink-0 ${night ? 'text-white/70' : 'text-cdc-muted'}`} aria-hidden="true" />}
  </>;
}

const lightTile = 'flex w-full items-center gap-3 rounded-xl border border-cdc-border bg-cdc-surface p-4 text-left no-underline transition-colors hover:border-cdc-primary/40 hover:bg-cdc-primary-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cdc-primary cursor-pointer';

export function RoleStep({ onPick, aiaHref }: { onPick: (role: Exclude<StudyGroupRole, 'self'>) => void; aiaHref: string }) {
  const { t } = useTranslation('studyGroups');
  return <>
    <StepTitle title={t('dialog.roleTitle')} intro={t('dialog.roleIntro')} />
    <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
      {ROLES.map(({ key, Icon }) => <li key={key}>
        {/* Self-learners go straight to Aia: a real link, not a further step. */}
        {key === 'self'
          ? <Link href={aiaHref} className={lightTile} data-testid="study-group-role-self"><RoleTileBody role={key} Icon={Icon} /></Link>
          : <button type="button" onClick={() => onPick(key)} className={lightTile} data-testid={`study-group-role-${key}`}><RoleTileBody role={key} Icon={Icon} /></button>}
      </li>)}
    </ul>
  </>;
}

function Benefit({ Icon, title, text }: { Icon: LucideIcon; title: string; text: string }) {
  return <li className="flex gap-3 rounded-xl border border-cdc-border p-4">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cdc-primary-soft text-cdc-primary-ink"><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
    <span><span className="block text-sm font-extrabold text-cdc-ink">{title}</span><span className="mt-1 block text-sm leading-relaxed text-cdc-muted">{text}</span></span>
  </li>;
}

const PARENT_STEPS = ['step1', 'step2', 'step3', 'step4'] as const;
const BENEFITS: Record<'teacher' | 'parent', [string, LucideIcon][]> = {
  teacher: [['progress', LineChart], ['skills', Target], ['ai', Bot]],
  parent: [['progress', LineChart], ['skills', Target], ['growth', TrendingUp]],
};

function PrimaryButton({ children, ...props }: { children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className="vip-btn-primary w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">{children}</button>;
}

/** Teacher / parent: why the tool helps them; the parent page also says plainly how it works today (a family group). */
export function BenefitsStep({ role, onNext }: { role: 'teacher' | 'parent'; onNext: () => void }) {
  const { t } = useTranslation('studyGroups');
  return <>
    <StepTitle title={t(`${role}.title`)} intro={t(`${role}.intro`)} />
    <ul className="m-0 grid list-none gap-3 p-0">
      {BENEFITS[role].map(([key, Icon]) => <Benefit key={key} Icon={Icon} title={t(`${role}.benefits.${key}Title`)} text={t(`${role}.benefits.${key}Text`)} />)}
    </ul>
    {role === 'parent' && <section aria-labelledby="study-group-parent-how" className="mt-5 rounded-xl border border-cdc-primary/30 bg-cdc-primary-soft p-4">
      <h3 id="study-group-parent-how" className="flex items-center gap-2 text-sm font-extrabold text-cdc-ink"><Info className="h-4 w-4 text-cdc-primary-ink" aria-hidden="true" />{t('parent.howTitle')}</h3>
      <p className="mt-2 text-sm leading-relaxed text-cdc-ink">{t('parent.howNote')}</p>
      <ol className="mt-3 grid gap-2 pl-5 text-sm leading-relaxed text-cdc-ink">
        {PARENT_STEPS.map((key) => <li key={key}>{t(`parent.how.${key}`)}</li>)}
      </ol>
    </section>}
    <div className="mt-6 flex justify-end">
      <PrimaryButton type="button" onClick={onNext} data-testid="study-group-next">{t('dialog.next')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></PrimaryButton>
    </div>
  </>;
}

const RULES = ['material', 'approval', 'privacy', 'free', 'minors'] as const;

/** The group rules and the platform Terms, acknowledged with a checkbox before "create" is enabled. */
export function RulesStep({ role, agreed, onAgree, onCreate, signedIn }: { role: 'teacher' | 'parent'; agreed: boolean; onAgree: (value: boolean) => void; onCreate: () => void; signedIn: boolean }) {
  const { t } = useTranslation('studyGroups');
  return <>
    <StepTitle title={t('rules.title')} intro={t('rules.intro')} />
    <ul className="m-0 grid list-none gap-2.5 p-0">
      {RULES.map((key) => <li key={key} className="flex gap-2.5 text-sm leading-relaxed text-cdc-ink">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cdc-primary-ink" aria-hidden="true" />{t(`rules.${key}`)}
      </li>)}
    </ul>
    <p className="mt-4 text-sm text-cdc-muted">
      {t('rules.termsNote')}{' '}
      {/* New tab, so the dialog (and the ticked box) is still here when the visitor comes back. */}
      <Link href={TERMS_HREF} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-cdc-primary-ink underline-offset-2 hover:underline">
        {t('rules.terms')}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </p>
    <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-cdc-border p-4 text-sm leading-relaxed text-cdc-ink">
      <input type="checkbox" checked={agreed} onChange={(e) => onAgree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[rgb(var(--cdc-primary))]" data-testid="study-group-agree" />
      <span>{t('rules.agree')}</span>
    </label>
    <div className="mt-6 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
      {!signedIn ? <p className="m-0 text-xs text-cdc-muted">{t('dialog.signInNote')}</p> : <span />}
      <PrimaryButton type="button" onClick={onCreate} disabled={!agreed} data-testid="study-group-create">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />{t(role === 'parent' ? 'rules.createParent' : 'rules.createTeacher')}
      </PrimaryButton>
    </div>
  </>;
}

const STUDENT_RULES = ['account', 'schedule', 'aia', 'honest', 'limits'] as const;

/** Student: how learning in a group works, then the class code (POST /api/course-mentor/learn/join via the section). */
export function StudentStep({ code, onCode, joining, error, onJoin, signedIn }: { code: string; onCode: (value: string) => void; joining: boolean; error: string | null; onJoin: () => void; signedIn: boolean }) {
  const { t } = useTranslation('studyGroups');
  const submit = (e: FormEvent) => { e.preventDefault(); if (!joining && isPlausibleClassCode(code)) onJoin(); };
  return <>
    <StepTitle title={t('student.title')} intro={t('student.intro')} />
    <h3 className="mb-3 text-sm font-extrabold text-cdc-ink">{t('student.rulesTitle')}</h3>
    <ul className="m-0 grid list-none gap-2.5 p-0">
      {STUDENT_RULES.map((key) => <li key={key} className="flex gap-2.5 text-sm leading-relaxed text-cdc-ink">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cdc-primary-ink" aria-hidden="true" />{t(`student.rules.${key}`)}
      </li>)}
    </ul>
    <form onSubmit={submit} className="mt-6 rounded-xl border border-cdc-border bg-cdc-bg p-4">
      <label htmlFor="study-group-code" className="mb-1.5 block text-sm font-bold text-cdc-ink">{t('student.codeLabel')}</label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input id="study-group-code" value={code} onChange={(e) => onCode(e.target.value)} maxLength={20} placeholder="ABC2345"
          autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={error ? true : undefined} aria-describedby={error ? 'study-group-code-error' : undefined}
          className="min-h-[2.75rem] w-full flex-1 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-sm font-bold uppercase tracking-widest text-cdc-ink placeholder:font-normal placeholder:tracking-normal placeholder:text-cdc-muted focus:border-cdc-primary focus:outline-none focus:ring-2 focus:ring-cdc-primary/30"
          data-testid="study-group-code" />
        <PrimaryButton type="submit" disabled={joining || !isPlausibleClassCode(code)} data-testid="study-group-join">
          {joining ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
          {t(joining ? 'student.joining' : 'student.join')}
        </PrimaryButton>
      </div>
      {error && <p id="study-group-code-error" role="alert" className="mt-3 text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>}
      {!signedIn && <p className="mt-3 text-xs text-cdc-muted">{t('dialog.signInNote')}</p>}
    </form>
    {signedIn && <p className="mt-4 text-sm">
      <Link href={LEARN_HREF} className="inline-flex items-center gap-1 font-bold text-cdc-primary-ink no-underline hover:underline">{t('student.myGroups')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
    </p>}
  </>;
}
