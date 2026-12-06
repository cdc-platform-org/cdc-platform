// The "digital skill passport" part of the public certificate check (pages/verify/[code].tsx): modules passed, practical
// tools included in the course, verified skills and how the result was assessed. Data: GET /api/courses/verify/:code ->
// data.passport (Backend services/learning/certificatePassport.ts); the module list is the course's own sections ("Course modules"), not a claim that each was passed one by one. Own ka/en dictionary like the page it sits in (visitors
// arrive from a printed QR code, with no site language chosen). Renders nothing for older answers without a passport.
// Wording is deliberately literal: tools are "included in the course" (there is no log of which ones a student opened), skills are
// "verified" only when the backend says it holds a record (skillsBasis), the exam score is never shown, and the page does not claim
// any accreditation - the structure note below is a description of the section order, not a compliance statement.
import type { CertificatePassport } from '../../types/lms';

type Lang = 'ka' | 'en';

const dict: Record<Lang, {
  title: string; modules: string; tools: string; toolsNote: string; skillsVerified: string; skillsProgram: string; assessment: string;
  examPassed: (pass: number | null, date: string) => string; completion: string; lessons: (n: number) => string; hours: (h: string) => string; structure: string;
}> = {
  ka: {
    title: 'ციფრული უნარების პასპორტი',
    modules: 'კურსის მოდულები',
    tools: 'პრაქტიკული ინსტრუმენტები',
    toolsNote: 'კურსში შემავალი ინსტრუმენტები',
    skillsVerified: 'ვერიფიცირებული უნარები',
    skillsProgram: 'კურსის პროგრამის უნარები',
    assessment: 'შეფასება',
    examPassed: (pass, date) => (pass === null ? `საბოლოო გამოცდა ჩაბარებულია, ${date}.` : `საბოლოო გამოცდა ჩაბარებულია (გამსვლელი ზღვარი ${pass}%), ${date}.`),
    completion: 'ყველა გაკვეთილი გავლილია და კურსის მოთხოვნები შესრულებულია.',
    lessons: (n) => `${n} გაკვეთილი`,
    hours: (h) => `${h} სთ ვიდეო`,
    structure: 'სექციების თანმიმდევრობა მიჰყვება Europass-ის სერტიფიკატის დანართს. ეს არის არაფორმალური განათლების სერტიფიკატი და არა აკრედიტებული კვალიფიკაცია.',
  },
  en: {
    title: 'Digital skill passport',
    modules: 'Course modules',
    tools: 'Practical tools',
    toolsNote: 'Tools included in the course',
    skillsVerified: 'Verified skills',
    skillsProgram: 'Skills taught in the course',
    assessment: 'Assessment',
    examPassed: (pass, date) => (pass === null ? `Final exam passed, ${date}.` : `Final exam passed (pass mark ${pass}%), ${date}.`),
    completion: 'All lessons completed and the course requirements met.',
    lessons: (n) => `${n} lessons`,
    hours: (h) => `${h} h of video`,
    structure: 'The sections follow the order of the Europass certificate supplement. This is a certificate of non-formal learning, not an accredited qualification.',
  },
};

const heading = 'text-[11px] font-bold uppercase tracking-widest text-slate-500';

export default function CertificatePassportBlock({ passport, lang }: { passport?: CertificatePassport | null; lang: Lang }) {
  if (!passport) return null;
  const t = dict[lang];
  const { modules, tools, skills, assessment } = passport;
  if (!modules.length && !tools.length && !skills.length && !assessment) return null;
  const hours = passport.totalSeconds && passport.totalSeconds > 0 ? (Math.round((passport.totalSeconds / 3600) * 2) / 2).toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-GB') : null;
  const facts = [passport.lessonCount ? t.lessons(passport.lessonCount) : null, hours ? t.hours(hours) : null].filter(Boolean).join(' · ');
  const date = assessment?.kind === 'EXAM' && assessment.date ? new Date(assessment.date).toISOString().slice(0, 10) : '';

  return (
    <section className="space-y-5 border-t border-slate-800 pt-5" data-testid="certificate-passport" aria-label={t.title}>
      <div>
        <h2 className="text-sm font-black text-emerald-300">{t.title}</h2>
        {facts && <p className="mt-0.5 text-xs text-slate-500">{facts}</p>}
      </div>
      {modules.length > 0 && (
        <div>
          <p className={heading}>{t.modules}</p>
          <ol className="mt-2 space-y-1 text-sm text-slate-200">
            {modules.map((m, i) => (
              <li key={`${i}-${m.title}`} className="flex gap-2"><span className="w-5 shrink-0 text-right text-slate-500">{i + 1}.</span><span>{(lang === 'en' && m.titleEn) || m.title}</span></li>
            ))}
          </ol>
        </div>
      )}
      {tools.length > 0 && (
        <div>
          <p className={heading}>{t.tools}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{t.toolsNote}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {tools.map((tool) => <li key={tool.key} className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-semibold text-cyan-200">{tool.label}</li>)}
          </ul>
        </div>
      )}
      {skills.length > 0 && (
        <div>
          <p className={heading}>{passport.skillsBasis === 'VERIFIED_RECORD' ? t.skillsVerified : t.skillsProgram}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {skills.map((s) => <li key={s} className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-200">{s}</li>)}
          </ul>
        </div>
      )}
      {assessment && (
        <div>
          <p className={heading}>{t.assessment}</p>
          <p className="mt-1 text-sm text-slate-200">{assessment.kind === 'EXAM' ? t.examPassed(assessment.passingScore, date) : t.completion}</p>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-slate-500">{t.structure}</p>
    </section>
  );
}
