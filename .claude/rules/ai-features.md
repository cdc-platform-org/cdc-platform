---
paths:
  - "Backend/src/services/{ai,courseMentorAgent,iako,educator,productAgent,exams,childrensBook,coloringPages,marketingPlanner}/**"
  - "Backend/src/services/{learning,languageTeacher,englishVoice,personalCourses,skillDiagnostic,knowledgeBase,knowledgeCurator,aiaKnowledge,aiaDemo,officeTutor,courseAgent,courseKnowledge,readyCourseAgent,videoTutorials,adminCopilot,bookStudio}/**"
  - "Backend/src/services/readinessScoringService.ts"
  - "Backend/src/routes/{ai,aiAgentsSuite,courseMentor,iako,educatorHub,mediaStudio,englishTutor,tts,skillTests,aiaTeacher,liveAvatar,readinessPassport,personalCourses,skillDiagnostic}.ts"
  - "Backend/src/routes/courses/examAndCertificates.ts"
  - "Frontend/pages/api/{chat,tts}.ts"
  - "Frontend/lib/**"
---

# AI features — loaded because you are touching code that calls a model

## Deterministic-First gate (docs/DETERMINISTIC_FIRST.md) — before adding or widening a call

- Take the first rung that works: code / SQL / algorithm → stored bank or template → cached earlier
  answer → model call. Scores, progress, mastery, gates, statuses, closed-answer grading and template
  text are never a model's job.
- Generate per shared unit (lesson, course, exam, skill, language + level), store it, reuse it; a
  per-learner generation of something learners could share is a defect.
- Durable cache in the DB or file storage keyed by `sha256(prompt version + tier + locale + normalised
  input)`; one generation per key in flight; in-memory caches only for repeat clicks.
- Smallest context: top-k retrieved chunks, capped history, `maxOutputTokens`, timeout, per-user cap,
  global daily budget on public endpoints, deterministic fallback when the provider or the cap says no.
- The plan / PR carries the "AI cost" block (§5 of the doc): why code cannot do it, tier, calls per
  action and per month, tokens and cost per call, cache key, limits, who pays (credits / pass / seat /
  platform), fallback.

## How the call is written

- **One choke point**: text-model calls go through `aiAgentService.callTextModel()` (Gemini fallback
  chain → Azure OpenAI). Do not construct a provider client in a feature.
- **Untrusted text stays data**: user messages, uploaded documents, fetched links and DB content
  written by users are fenced as data in the prompt and can never choose tools, URLs, recipients,
  prices or permissions. Model output is untrusted too — validate before storing, rendering or acting.
- **No raw model HTML**: never pass model or user text to `dangerouslySetInnerHTML` without sanitizing.
- **Server-side fetches of user URLs** (course-mentor links, imports): http/https only, block private,
  loopback, link-local and cloud-metadata addresses (also after redirects), cap size and time.
- **Access and cost**: reuse the access/usage checks of the neighbouring endpoint you copy from (paid
  course access window, AI tool usage rules); cap attempts and tokens; no unbounded loops of calls.
- **Georgian quality**: Georgian a person reads comes from a capable model, never the cheapest tier
  without a quality check; correct cases, no English calques.
- A model may **draft**; deterministic code decides money, access, grades of record and anything that
  gets published.
- Tests mock `callTextModel`; assert the prompt fences user text and that bad model output is handled.
