---
paths:
  - "Backend/src/services/{ai,courseMentorAgent,iako,educator,productAgent,exams,childrensBook,coloringPages,marketingPlanner}/**"
  - "Backend/src/routes/{ai,aiAgentsSuite,courseMentor,iako,educatorHub,mediaStudio,englishTutor,tts}.ts"
  - "Frontend/pages/api/chat.ts"
  - "Frontend/lib/**"
---

# AI features — loaded because you are touching code that calls a model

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
