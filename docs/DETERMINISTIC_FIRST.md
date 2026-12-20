# Deterministic-First / Minimal-AI — platform rule

> **მფლობელისთვის:** სავალდებულო წესი 2026-12-20-დან. რასაც კოდი, SQL, ალგორითმი ან წინასწარ შენახული
> ბანკი წყვეტს, AI-ს არ ვაძლევთ. AI მხოლოდ იქ, სადაც ლოგიკა ვერ წყვეტს (თავისუფალი ტექსტის შეფასება,
> არასტრუქტურირებული კითხვა-პასუხი, ახსნა მოთხოვნით, მასალის პირველი დრაფტი). AI-ს პასუხი ქეშირდება ან
> DB-ში ინახება და მეორედ ფულად აღარ გვიჯდება. ახალ AI გამოძახებას PR-ში უნდა ახლდეს „AI ხარჯის" ბლოკი
> (§5). §7-ში არის 2026-12-20-ის აუდიტი: რა უნდა გადავიდეს ლოგიკაზე და რა თანმიმდევრობით.

Applies to every new feature and to every AI call you touch. Older code is brought in line through the
audit list in §7, one PR at a time; the rule is not a reason to rewrite a working flow in passing.
Related: `.claude/rules/ai-features.md` (how an AI call is written), `REVIEW.md` (how it is reviewed),
`docs/ARCHITECTURE.md` §5 (conventions).

---

## 1. The decision ladder

Before writing an AI call, take the first rung that works:

1. **Code / SQL / algorithm** — the answer follows from data we hold.
2. **A stored bank or template** — questions, hints, explanations, messages written once (by a person
   or by a model, then reviewed) and reused for every learner.
3. **A cached earlier AI answer** — the same input was already sent to a model; serve the stored result.
4. **An AI call** — the cheapest tier that meets the quality bar, bounded (§4), metered and justified
   in the PR (§5).

Why: AI calls are the platform's largest variable cost, the slowest step of a request and the only
part that answers differently twice. Deterministic code is free per call, fast, testable and gives a
learner the same grade for the same answer.

## 2. Always deterministic (no model call)

- filtering, sorting, search ranking (BM25 / vectors are retrieval, not generation), pagination;
- scores, grades of record, progress %, readiness, streaks, certificates;
- weak-topic detection, mastery status, spaced repetition / Leitner scheduling, exam gates;
- validation, status transitions, access and pricing decisions (also `REVIEW.md` invariant 5);
- template messages: notifications, e-mails, reminders, "next step" hints, empty states;
- UI and TTS text preprocessing: language detection, Markdown / emoji stripping, number and abbreviation
  expansion, sentence splitting, voice choice (see `Frontend/src/utils/georgianVoicePolicy.ts`);
- grading closed answers: multiple choice, true/false, ordering, matching, fill-in-the-blank against a
  list of accepted answers (normalised: case, spaces, punctuation; small typo tolerance where safe).

## 3. Where AI is allowed

- **Free-text evaluation** — essays, open answers, code review, project work (rubric in, score + feedback out).
- **Unstructured Q&A** — a tutor or assistant answering a question no bank covers.
- **Contextual explanation** — only on the learner's request ("explain it differently") or after
  repeated failure (e.g. 3 wrong answers in a row on one topic), never on every wrong answer.
- **First draft of synthetic material** — lesson text, a question bank, a translation, a summary. The
  draft is stored, reviewed where the feature requires it, and then reused: a draft generated per
  learner when it could be shared per lesson / course / language is a defect.

A model drafts; deterministic code decides money, access, grades of record and anything published.

## 4. Caching, deduplication, context and limits

- **Generate per shared unit, not per learner.** The unit is the smallest thing several people share:
  lesson, course, exam, skill, language pair + level, article. Store the result with that key.
- **Cache key** = `sha256(prompt version + model tier + locale + normalised input)`. Durable or shared
  results go to the database or file storage (the Georgian TTS cache in
  `Backend/src/services/ai/geminiTtsService.ts` is the reference); in-memory caches are only for a
  repeat click within minutes, because they vanish on restart and are per App Service instance.
- **Dedup in flight**: one generation per key at a time (row lock or reservation, see
  `courseMentorAgent/remedialService.ts` `reserveRound`), so two tabs do not pay twice.
- **Send the smallest context that answers**: retrieved top-k chunks (`knowledgeBase/hybridSearch.ts`),
  never a whole knowledge base; chat history capped by turns and characters; long documents split into
  chunks and processed once at ingestion, not per question.
- **Fallback and limits on every call**: through `aiAgentService.callTextModel()` (or a metered wrapper
  over it), `maxOutputTokens`, a timeout, a per-user cap, a global daily budget for public or anonymous
  endpoints, and a deterministic fallback (a static bank, a template, a clear "try later") when the
  provider is down or the cap is reached.
- **Retries cost money**: a response that was billed and then rejected (bad JSON) counts. Prefer
  structured output and schema validation; do not stack retry loops on top of the choke point's own.

## 5. Provider and credit awareness — the "AI cost" block

Every plan and every PR that adds an AI call, or makes an existing one run more often or with a bigger
context, includes this block (PR description or the plan message in chat):

```
### AI cost
- Why code / SQL / a bank / a cache cannot do it:
- Call site (file:function) and tier (mini = gpt-4o-mini class, main = gpt-4o class, Gemini, TTS, embeddings):
- How often: calls per user action, per learner per month, per day at expected volume:
- Size: prompt + output tokens per call (estimate) and cost per call (USD / GEL):
- Cache / dedup key, or why every call is unique:
- Limits: per-user cap, global budget, maxOutputTokens, timeout:
- Who pays: credits (services/aiCredits), seat / pass price (config/courseMentorPricing.ts,
  config/learningPassPricing.ts), the mentor ledger (config/aiCostBudget.ts), or the platform (free):
- Fallback when the provider fails or the cap is reached:
```

List prices for the estimate: `Backend/src/config/aiCostBudget.ts` (`MODEL_PRICING_USD`, `USD_TO_GEL`),
language teacher `config/languageTeacher/pricing.ts`, credits `services/aiCredits/creditCosts.ts`. Re-check
them against the Azure invoice when the estimate decides a price.

## 6. Patterns to copy (already deterministic-first)

| Pattern | Where |
|---|---|
| Mastery status from pure arithmetic (bar 80, streak 2) | `courseMentorAgent/topicMastery.ts` |
| Multiple-choice grading without a model, stored explanation shown | `courseMentorAgent/taskService.ts` (`isQuizCheck`) |
| Audio generated once per text + voice, then downloaded | `ai/geminiTtsService.ts`, `routes/tts.ts` read-aloud |
| BM25 always available, vectors optional, query embeddings cached | `knowledgeBase/hybridSearch.ts`, `courseMentorAgent/retrieval.ts` |
| Contextual retrieval with a deterministic context (title + folder), no LLM per chunk | `knowledgeBase/chunkContext.ts` |
| Per-goal cache + per-IP and global daily budget on a public AI endpoint | `skillDiagnostic/goalService.ts`, `goalLimits.ts` |
| Numbers from code, model only writes the sentences | `courseMentorAgent/analyticsSummary.ts` |
| Keyword fast path before a classifier call | `iako/iakoScopeService.ts` |
| Cheap tier for volume, escalation by rule, real token ledger | `courseMentorAgent/mentorModels.ts`, `aiCostLedger.ts` |
| Anti-cheat from browser signals, zero AI cost | `courseProctoring/` (Focus Guard) |

## 7. Audit snapshot — 2026-12-20

Read-only audit of `azure/main` at `ad4ad8910`. Effect = cost/latency saved; size = expected PR size.
Re-check each item against the code before starting it: line numbers drift.

### P1 — quick wins (no or tiny schema change)

| # | Where | Problem | Fix | Effect / size |
|---|---|---|---|---|
| P1-1 | `Frontend/pages/api/chat.ts` (handler), `Frontend/lib/cdcKnowledgeBase.ts` (`getCdcKnowledgeContext`), `Frontend/lib/gemini.ts` | Public homepage assistant: no sign-in, no rate limit, no message or history cap; every turn sends the whole published knowledge base plus the full browser-supplied history | Cap message and history (turns + chars), per-IP + global daily budget (copy `skillDiagnostic/goalLimits.ts`), top-k retrieval instead of the full knowledge base | High / S–M |
| P1-2 | `iako/iakoAssistantService.ts` (`classifyScope` call before the answer) | Two to three model calls per message; the classifier gets up to 14 000 chars of context and the screenshots, which the answer call then pays for again | Skip the classifier when the conversation is already in scope or retrieval hits clearly; never send images to it; or one call returning `{ outOfScope, reply }` | Medium / S |
| P1-3 | `educator/englishTutorService.ts` `generatePlacementTest`, `routes/englishTutor.ts` `GET /placement-test` | A new 12-question placement test is generated for every user, although it depends only on the native language | Store a few variants per native language (file storage, no migration) and rotate | Medium / S |
| P1-4 | `readinessScoringService.ts` `evaluateSubmissionWithAi`, `routes/readinessPassport.ts` `POST /readiness/:courseId/ai-evaluate` | The evidence hash is stored, and the sync path honours it, but the explicit endpoint calls the model again on unchanged evidence | Return the stored score and critique when `aiEvidenceHash` matches | Low–Medium / XS |
| P1-5 | `educator/teacherQuizService.ts` (free-text grading) | One model call per open question per student; a class often gives identical short answers | Normalised exact match with the model answer first; cache per (question, normalised answer) | Medium / S |

### P2 — core algorithms (move to deterministic logic and banks)

| # | Where | Problem | Fix | Effect / size |
|---|---|---|---|---|
| P2-1 | `courseMentorAgent/taskService.ts` `generateTasks` (practice + 10-question lesson test on the main tier), `remedialService.ts` (one model call per practice round) | Every learner gets freshly generated questions for the same lesson; every weak-topic round is a model call | Shared per-lesson question bank (MCQ, true/false, fill-in, ordering, matching + stored explanation and source paragraph), Leitner scheduling, deterministic grading; AI only for open answers and an on-request "explain differently" (cached) — the Mastery Drill plan | High / L (migration, 2 PRs) |
| P2-2 | `routes/courses/examAndCertificates.ts` `POST /:id/exam/start` → `exams/aiExamService.ts`; `routes/skillTests.ts` `POST /generate` → `learning/skillTestService.ts` | Certificate exam and skill tests are generated by a model on every attempt (temperature 0.7): cost per attempt and uneven difficulty between candidates | Question pool per (exam, language) / (skill, language), generated once and reviewable; seeded sampling per attempt; weak topics weight the draw; regenerate on a content hash change | Medium cost, High fairness / M (migration) |
| P2-3 | `languageTeacher/attemptsService.ts` `startAttempt`, `routes/englishTutor.ts` tutor lesson | Listening / reading / writing tasks generated per attempt per user | Item pool per (language pair, skill, level, topic); serve an item the learner has not seen; generate only when the pool is used up; audio stored with the item | Medium–High / M (migration) |

### P3 — structural

| # | Where | Problem | Fix | Effect / size |
|---|---|---|---|---|
| P3-1 | `ai/aiAgentService.ts` `callTextModel` | No shared response cache: each feature builds its own (in-memory in `analyticsSummary.ts`, `courseTutorService.ts`) or none (`aiTranslateService.ts` `translateCourse` sends the whole course again on every click, unchanged texts included) | Opt-in `cacheKey` option backed by an `ai_response_cache` table (key §4, TTL per feature) | Medium / M (migration) |
| P3-2 | `aiCostLedger.ts`, `languageTeacher/meteredLlm.ts`, `aiCredits/`, TTS caps | Usage is metered per feature; the homepage chat, Iako, exams, readiness and skill tests are not metered at all | One usage ledger (feature, tier, tokens, cache hit, cost) + admin view, so the next audit is numbers, not estimates | High visibility / L |
| P3-3 | `ai/aiAgentService.ts` (`MAX_ATTEMPTS` on bad JSON) + `mentorModels.ts` `jsonWithModel` (2 rounds) | A malformed answer can be billed up to ~6 times before the Gemini fallback | Structured output (JSON schema) where the provider supports it; one billed retry at most | Low–Medium / M |
| P3-4 | `personalCourses/generation.ts` | Each learner's personal course generates its own outline and lessons on the main tier (up to 7 500 output tokens a lesson) | Shared lesson library keyed by normalised topic + level + locale + sources hash; adapt instead of regenerate | High at scale / L |

Side finding (not cost): `routes/englishTutor.ts` `GET /placement-test` returns `raw: questions`, which
includes `correctAnswer`, although the comment above it says the client never sees the key. Check it
together with P1-3.
