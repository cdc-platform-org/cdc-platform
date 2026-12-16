/**
 * Live check of the full-lesson drafter (videoTutorials/lessonDraft.ts) with the real model: prints length, minutes, slide roles and
 * question positions, and writes the plan JSON to argv[2] for reading. Prints no keys. Run: pnpm exec ts-node --transpile-only scripts/lessonDraftLive.ts <out.json>
 */
import fs from 'fs';
import { isAiAgentConfigured } from '../src/services/ai/aiAgentService';
import { LessonStandardError, draftFullLessonPlan } from '../src/services/videoTutorials/lessonDraft';
import { lessonMinutes, spokenMinutes } from '../src/services/learning/lessonBlueprint';

async function main() {
  if (!isAiAgentConfigured()) { console.log('AI text model is NOT configured in this environment.'); process.exit(2); }
  const started = Date.now();
  let plan: Awaited<ReturnType<typeof draftFullLessonPlan>>;
  try { plan = await draftFullLessonPlan({
    course: 'JavaScript დამწყებთათვის', section: 'საფუძვლები', title: 'ცვლადები: let და const',
    notes: 'ცვლადი ინახავს მნიშვნელობას. let-ით შექმნილი ცვლადის შეცვლა შეიძლება, const-ით შექმნილის არა. სახელი უნდა იყოს გასაგები. ცვლადი უნდა გამოცხადდეს გამოყენებამდე.',
    assignment: 'შექმენი ცვლადები სახელისა და ასაკისთვის და დაბეჭდე წინადადება კონსოლში.',
  }, 'ka', 10); } catch (e) { if (!(e instanceof LessonStandardError)) throw e; console.log(`STANDARD NOT MET: ${e.issues.map((i) => i.code).join(',')}`); plan = e.plan; }
  const chars = plan.slides.reduce((n, s) => n + s.narration.length, 0);
  console.log(`seconds to draft: ${Math.round((Date.now() - started) / 1000)}`);
  console.log(`slides: ${plan.slides.length}, questions: ${plan.checkpoints.length} after slides ${plan.checkpoints.map((c) => c.afterSlide).join(',')}`);
  console.log(`narration chars: ${chars}, speech min: ${spokenMinutes(chars, 'ka').toFixed(1)}, lesson min (with 10 practice): ${lessonMinutes(plan, 10, 'ka').toFixed(1)}`);
  console.log(`per-slide chars: ${plan.slides.map((s) => s.narration.length).join(' ')}`);
  fs.writeFileSync(process.argv[2] ?? 'plan.json', JSON.stringify(plan, null, 2), 'utf8');
}
main().catch((e) => { console.error('FAILED:', e instanceof Error ? e.message.slice(0, 400) : e); process.exit(1); });
