# Book Studio — Phase A1 report (Bible + Book Engine core)

Plan: `docs/plans/AI_BOOK_AUTHOR_AGENT.md` §4, §9A, §9C. Builds on A0 (PR 254). **Contains a migration** (additive: 2 enums, 5 tables, no change to existing tables; not deployed).

## What A1 adds
- **Bible** (`schemas/bookStudioBible.ts`, `services/bookStudio/bible/`): Zod schema with `schemaVersion`; every save = an immutable `StudioBibleVersion` + content hash (key-order independent); saving identical content is a no-op; optimistic concurrency (`expectedVersion`, and the version is part of the UPDATE filter so two simultaneous saves cannot both win); lock/unlock of `visual` and `character:<id>` — a locked part cannot be changed by a save, unlocking records it in `staleParts` for downstream modules.
- **BibleContext** (`bibleContext.ts`): deterministic prompt fragments for text/image/voice/video built by code. One canonical character descriptor used by every module; all admin text is fenced as data and fence markers inside it are neutralised.
- **Prompt builder** (`pipeline/prompts.ts`, `PROMPT_VERSION = a1-1`): pure functions, byte-identical output for identical input, SHA-256 per prompt stored on every run. KA prompts are written natively in Georgian (instructions and wording), never translated from English; JSON keys stay English.
- **Outline stage** + admin gate #1 (approving locks regeneration; language cannot change after it).
- **Chapter stage**: draft (content-block JSON) → QA cycles (max 2) → rolling book memory. Only flagged blocks are rewritten and a block cannot change type. A chapter that still fails QA is saved `QA_FAILED` with the report, never shipped silently. Previous chapter's memory + last 300 words feed the next chapter.
- **Linguistic QA** (`qa/linguisticQa.ts`, lexicons in `languages/lexicons.ts`): EN clichés/rhythm/openers; KA adds calque and filler lexicons, Mkhedruli script purity per paragraph, Cyrillic/Latin leakage, NFC, historic/Mtavruli letters, quote/dash/space conventions; KA output language guard (a KA stage rejects non-Georgian output).
- **Georgian literary-editor pass**: a dedicated model call (Georgian persona, structured findings) runs on every KA chapter before it can be `READY_FOR_REVIEW`.
- **costGuard integration**: every model call goes through `runJsonStage` → `costGuard.guarded()` (reserve before the call; settle at real token cost; bad answers are billed and logged; a call that never reached the provider is released). Costs are shown to the admin BEFORE each paid action (estimate + worst case). Azure only (`azureOnly: true`), no Gemini fallback for manuscript text.
- **Admin**: Bible and Manuscript tabs in `/admin/book-studio` (JSON Bible editor, locks, version history, outline/chapter gates with price-before-click).
- Migration `20261215200000_book_studio_a1`: `studio_bibles`, `studio_bible_versions`, `studio_outlines`, `studio_chapters`, `studio_stage_runs`.

## Verified
tsc (Backend, Frontend), eslint 0 errors, jest against a private Postgres DB (service + route suites with a scripted fake model: caps stop a call before it is made, billed retries, language guard, repair-only-flagged-blocks, QA_FAILED, approval gates, concurrency, locks).

## NOT verified — be honest
- **No real model call was made.** Prompt quality, JSON compliance and cost numbers are unmeasured; token prices (`BOOK_STUDIO_TEXT_*_USD_PER_M`) are the platform's general rates, VERIFY on the Azure invoice. The first real book is the measurement (plan §8.1).
- **Georgian quality is not proven.** The calque/filler lexicons are a starter set to be edited by the native-speaker editor; a native read remains a required gate before publishing any KA book (plan §9A.4, §11). The blind model test (M0) has not run.
- The Bible editor is raw JSON; a structured form comes later. Images, the typesetter hookup and the originality gate are later milestones.
- Outline/chapter UI was type-checked and linted but not exercised in a browser against a live backend.
