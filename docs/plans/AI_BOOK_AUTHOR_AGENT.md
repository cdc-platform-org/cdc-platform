# AI Book Studio — independent Publishing & Transmedia Studio (architecture plan)

Status: **PLAN ONLY** (2026-12-15). No code, no migration, no Azure resource is created by this document.
Branch: `docs/ai-book-author-agent-plan` (cut from `azure/main`).
Scope (2026-12-15 extension, §9B–§9H): a **standalone modular studio** with its own admin console `/admin/book-studio`, one shared
Story & Character Bible, and four modules — Book Engine, Marketing & Mockups, Audiobook Studio, Film Studio — delivered in phases A–D (§10).
Sections 1–9A describe the Book Engine (Module 1) in detail; `bookAuthor` in older wording now reads `bookStudio`.
Goal of Module 1: one admin-run pipeline that turns a genre choice into a KDP-ready print interior, a KDP full-wrap cover,
a screen-optimised Etsy PDF and a listing kit, with a lawful originality gate and a hard cost ledger.

## Owner decisions recorded (2026-12-15)
| # | Decision | Effect on the plan |
|---|---|---|
| 1 | **Standalone Studio approved.** `/admin/book-studio`, `Studio*` tables, import-boundary lint rule and the one-way "Send to Digital Market" button stay strictly isolated. | §9B is binding; no reuse of Digital Market agent code. |
| 2 | **Phase order A → B → C → D approved.** B–D do not start until Phase A ships and the owner approves the first generated book. The $5–10 validation spikes (B0/C0/D0) run before full implementation of each module. | §10 gates are mandatory. |
| 3 | **ACX/Audible risk accepted.** ACX mastering specs are our quality standard for cdc.org.ge, Etsy and AI-friendly platforms (e.g. Google Play, Spotify — each platform's AI-narration rules verified before upload). **No promise of Audible acceptance.** | §9E.3 wording stays; UI/listing copy must not claim Audible distribution. |
| 4 | **Georgian TTS: start with Azure `ka-GE` in C0.** The TTS adapter interface stays modular so ElevenLabs (or another vendor) can be plugged in later if multi-voice Georgian casting needs it; a new vendor still needs a separate owner approval. | §9E.2: provider is an adapter (`TtsProvider`: `listVoices`, `synthesize`, `capabilities`), selected per language in `StudioSettings`. |
| 5 | **Spend limits approved:** `costGuard.reserve()` before every paid call; **default daily cap $50/day, configurable in admin**; **storyboard approval mandatory before any video generation spend.** | §9H: daily cap default $50 (monthly cap $400 stays a configurable default); film video stage cannot start without an approved board. |

Still **plan-only**: no code, migration or Azure change is made by this document or its PR.

Numbers marked **(est.)** are estimates from list prices and must be re-measured in Milestone 0.
Numbers marked **(verify)** are KDP/Etsy rules taken from the brief or from memory; they must be checked against
KDP's current published specs and its cover-template calculator before M3 is accepted (see §7.3).

---

## 1. What already exists (reuse, do not rebuild)

| Need | Existing code | Decision |
|---|---|---|
| Children's picture-book pipeline (cast, style, story plan, scene QA, page images, PDF, finishing, edit-anytime) | `Backend/src/services/childrensBook/*` (`bookCastService`, `bookStyleSamples`, `bookIllustrationStyles`, `bookSceneQaService`, `bookImageOptimizer`, `bookFinishedEditService`) | **Reuse for the illustrated-children's genre** (cast/style lock, scene QA). Do not extend `BookProject`: it is per-customer, pricing/page-count locked (5/10/15/20 pages), A4-only PDF. |
| Current PDF engine | `bookPdfService.ts` — `pdf-lib` + `sharp` + `@pdf-lib/fontkit`, A4, mm print presets, bleed list | Keep for the customer product. Too low-level for running heads, drop caps, TOC, widow control → new engine (§5). |
| Fonts (Georgian + Latin, OFL, embeddable) | `bookFonts.ts` via `@fontsource/*` `.woff` | Reuse the font catalog; add Latin book faces (serif text + display) and convert/ship `.ttf/.otf` for Typst (`woffToSfnt.ts` already exists). |
| Image generation | `ai/azureImageService.ts` (gpt-image-2, separate Azure resource, custom sizes up to 2048×3072, edit endpoint via `toFile`) | Reuse. |
| Text generation | `callTextModel` / `callTextModelPlain` in `ai/aiAgentService.ts`; mini vs full tier as in `productAgent/ai.ts` (`RunCost`) | Reuse. **All text goes through `callTextModel`** (CLAUDE rules). |
| Per-run cost accounting | `productAgent/ai.ts` `RunCost` (tokens → USD, env-overridable rates), `ProductAgentRun`, `courseMentorAgent/aiCostLedger.ts`, `AiGenerationLog` | Reuse the `RunCost` pattern; add a per-book cost ledger (§8). |
| Product-agent shape (settings, daily spend cap, queue with `recoverInterruptedRuns`, admin routes, listing text, mockups, QA, trend briefs) | `Backend/src/services/productAgent/*` | **Closest template.** Same module layout, same one-job-at-a-time chain, same recovery sweep, same spend cap. |
| Listing text, mockups | `productAgent/listingText.ts`, `mockups.ts` (sharp compositing onto a generated room library) | Reuse for `listing-kit.json` and the "3D mockup preview" (§9). |
| Trend briefs | `productAgent/trends.ts` (weekly brief from our own sales + model knowledge + calendar; **live web search deliberately not used**, Azure-only billing) | Reuse; live research is an owner decision (§3.1). |
| Storage | `integrations/privateBlobStorage` (private Azure Blob + SAS), `childrensBook/bookStorageService.ts` logical-key pattern | Reuse. Keys: `author-books/<bookId>/...`. |
| Credits | `aiCredits/creditCosts.ts` (+ Frontend twin), `creditService.spendCredits`, `toolAccess/*` | Add `book-studio.*` keys only when/if offered to users (§8.3). |
| Admin routing | `routes/admin/*`, `server.ts` mount table | New `routes/admin/adminBookStudio.ts`. |

Not present, and needed: a book-grade typesetting engine, a KDP preflight validator, a spine/cover calculator,
an originality gate, an editorial QA loop, an EPUB exporter (optional).

---

## 2. Architecture overview

```
Admin UI (/admin/book-studio)                      Backend/src/services/bookStudio/
  genre + brief ───────────────►  runner.ts  (one job at a time, resumable, spend-capped)
                                     │
   S0 research ─► S1 plan ─► S2 draft ─► S3 edit/QA ─► S4 art ─► S5 typeset ─► S6 preflight ─► S7 listing kit
   (trends.ts)   (outline,   (chapter   (editor +    (style    (Typst:       (KDP validator,  (mockups,
                  style      by         originality  guide →   interior,     blocks export    SEO, keywords)
                  bible)     chapter)   gate)        images)   cover, etsy)  on failure)
                                     │
        every stage writes: AuthorBookStage row (status, input hash, output blob key, cost, model, tokens)
        every artifact lives in private blob: author-books/<id>/{brief,outline,style,chapters/,art/,build/,export/}
```

Design rules:
1. **Stage = pure function of (inputs, hashes) → artifact.** Re-running a stage with unchanged input hash is a no-op;
   a failed stage resumes from its last good artifact (the product agent's `recoverInterruptedRuns` pattern).
2. **Human gates** (default ON): after S1 (outline + style bible), after S3 (manuscript), after S4 (art), before
   export is marked `READY`. KDP/Etsy upload stays manual (KDP has no publishing API; Etsy upload is out of scope).
3. **Admin-only first** (`requireAdmin`), exactly like the product agent. User-facing sale is a later milestone (§8.3).
4. **Deterministic typesetting.** The model never emits PDF layout; it emits structured content (Markdown subset +
   JSON blocks). The layout engine is fixed code + templates, so a book can be rebuilt identically at any page count.
5. **Idempotent costs.** Each paid call writes a cost event keyed by `(bookId, stage, itemKey, attempt)`; a retry never
   double-bills the ledger.

### 2.1 Proposed data model (needs owner approval — migration, "architecture" size)

New tables, no change to `BookProject`:
- `AuthorBook` — id, createdById, genre, language, working title, trim preset, paper type, color mode, bleed on/off,
  target word count, status (`DRAFT|RESEARCH|PLANNED|WRITING|EDITING|ART|TYPESET|PREFLIGHT_FAILED|READY|ARCHIVED`),
  `styleBibleKey`, `visualGuideKey`, `finalPageCount`, `spendUsdMicros`, `spendCapUsdMicros`.
- `AuthorBookStage` — bookId, stage, itemKey (chapter/image id), attempt, status, inputHash, outputKey, model, tokensIn,
  tokensOut, images, costUsdMicros, error, timestamps. Unique `(bookId, stage, itemKey, attempt)`.
- `AuthorBookAsset` — bookId, kind (`ILLUSTRATION|COVER_ART|MOCKUP|FONT_SUBSET|EXPORT`), blob key, pixel w/h,
  effective DPI at placed size, sha256.
- `AuthorBookTrendBrief` — genre, niche candidates JSON, source flag, createdAt (or reuse `ProductAgentTrendBrief` with
  a `domain` column — decide at implementation; reuse preferred).
- Exports are `AuthorBookAsset(kind=EXPORT)` rows; `listing-kit.json` is also stored as a column for admin edit.

---

## 3. Stage 0 — trend & niche research (originality-first)

### 3.1 Inputs and the live-web question
Today's agent deliberately uses **no live web search** (Azure-only billing). Two tiers:
- **Tier A (default, no new cost):** model market knowledge + our own sales/outcomes data + seasonal calendar
  (`trendIntel/calendar`) → ranked sub-niches, reader pain points, keyword/title angles, price band.
- **Tier B (owner decision):** Azure AI Foundry "Grounding with Bing Search" (separate Azure resource, per-call fee)
  for live Amazon/Etsy/Google Trends signals. Without a live source, "current trends" claims are only as fresh as the
  model — the UI must label the brief with its source tier. **Not enabled in this plan.**

### 3.2 Output: `MarketBrief` (JSON, schema in `Backend/src/schemas/bookStudio.ts`, Zod)
`genre`, 5–8 candidate sub-niches each with: reader, pain point, desired outcome, competing-angle summary
(**described in our own words, never quoted titles/outlines**), differentiation hook, estimated demand tier, 3 title
angles, primary keyword + 7 backend-keyword candidates, risk flags (trademark, health/finance claims, children's
privacy). Admin picks one niche → `AuthorBook.nicheChoice`.

### 3.3 Anti-plagiarism rules (hard constraints, enforced in code, not only in prompts)
- Research prompts receive **no copied text**: competitor information is reduced to attribute tags
  (`format`, `promise`, `audience`), never titles' chapter lists or prose.
- **Banned-IP list** (data file, owner-editable): famous characters, brands, franchise names, living authors' names;
  checked on brief, outline, manuscript, image prompts and the listing kit. Hit ⇒ stage fails, not warns.
- Unique angle must be stated as a one-sentence `uniqueClaim` and each chapter must reference it (checked at S3).

---

## 4. Stages 1–3 — writing pipeline

### Stage 1 — Plan (full model, small output)
Artifacts: `audience.json`, `outline.json` (parts → chapters → beats, target words per chapter, exercise/callout slots
for non-fiction, scene list for fiction/children's), `styleBible.json` (voice, reading level, sentence-length
distribution, banned phrases, glossary/terminology, name registry, recurring-concept list, formatting vocabulary:
callout types such as `Try this`, `Case`, `Checklist`), and `visualGuide.json` (§6). Admin gate #1.

### Stage 2 — Draft, chapter by chapter
- One call per chapter (long-form; second call to continue if the length target is missed — never pad).
- Context window per chapter = style bible + outline + **rolling "book memory"** (≤1.5k tokens: facts, terms, running
  examples, names, promises made earlier) + the previous chapter's last 300 words. The memory is updated by a mini-model
  call after each chapter, so chapter 12 stays consistent with chapter 2 without sending the whole book.
- Output is a **content-block document**, not free text: `{type: heading|para|list|callout|exercise|quote|figure|scene_break, ...}`.
  This is what the typesetter consumes; it removes Markdown ambiguity and lets us lint structure.
- Non-fiction chapter contract (checked mechanically): hook → concrete example(s) → framework → exercise/callout →
  recap; at least N concrete examples (named scenarios, numbers) and one exercise per chapter.
- Fiction/children's: scene list is generated first (S1), then prose per scene with character-state sheet.

### Stage 3 — Editorial & QA (the part that makes it "not AI slop")
Four passes, each a separate call/model so failures are attributable:
1. **Structural editor:** coherence, pacing, repeated points, promised-but-missing content → patch instructions.
2. **Line editor:** rewrites flagged passages against the style bible; applies the **cliché/filler lexicon**
   (data file: "in today's fast-paced world", "delve", "tapestry", "it is important to note", stacked tricolons, uniform
   paragraph rhythm…). Metric gate: lexicon hits per 1k words ≤ threshold; sentence-length variance ≥ threshold.
3. **Consistency/fact check:** names, dates, numbers, terms against `bookMemory` + registry; every factual claim that is
   checkable gets a `claim` record; **unverifiable statistics/quotes/citations are removed or rewritten as
   non-specific** (no invented sources — hard rule; health/legal/financial claims flagged for human review).
4. **Originality gate** (see §4.1). Up to 2 automatic rewrite cycles per failing chapter, then it blocks for admin.
Admin gate #2 shows a diff-style report: metrics, flagged claims, similarity results, per-chapter cost.

### 4.1 Automated originality / repetition check
No tool can *prove* originality against all copyrighted text, so the gate is layered and the doc says so:
- **Internal repetition:** n-gram (5–8) self-overlap between chapters; paragraph embedding clustering
  (`text-embedding-3-small`, already provisioned) flags near-duplicate paragraphs/openers.
- **Cross-book:** embedding + shingle comparison against every previous `AuthorBook` manuscript and our own catalog
  (stops us publishing near-copies of ourselves, which KDP penalises as duplicate content).
- **Known-text imitation probe:** LLM-judge prompt (mini) given only our passage: "does this reproduce or closely
  paraphrase a well-known published work? name it" + banned-IP list. Low-recall by nature → treated as a tripwire, not proof.
- **Optional external:** a plagiarism-detection API (Copyleaks-class) on the final manuscript — a **new vendor/cost,
  owner decision**; recommended before the first real publication, not for every draft.
- **Process control:** the brief never contains competitor prose, so there is nothing to copy; every manuscript is
  admin-approved before export.
- **Publishing policy:** KDP and Etsy both require disclosure of AI-generated content in their listing flows (**verify**
  current wording). The listing kit includes a `disclosure` field and the admin checklist makes it a required tick.

---

## 5. Typesetting engine

### 5.1 Candidates

| | **Typst** (recommended) | Playwright/Chromium + Paged.js / CSS Paged Media |
|---|---|---|
| Output determinism | Same binary + same inputs ⇒ same PDF; no browser version drift | Chromium upgrades change layout; Paged.js is a JS polyfill on top |
| Speed/memory | Sub-second to a few seconds for 300 pages; ~tens of MB | Seconds–minutes; Chromium + large images = 1 GB+ spikes on an App Service instance |
| Ops footprint | **One static binary** in the backend image | Chromium (~400 MB) in image; Frontend already carries Playwright but Backend does not |
| Mirrored margins, running heads, TOC, page numbering, footnotes | Native (`page(margin: (inside:, outside:))`, `header/footer` with `context`, `outline()`, counters) | Via `@page :left/:right`, margin boxes — Paged.js polyfills part of it |
| Widow/orphan, hyphenation, justification | Optimal line breaking, `costs` for widows/orphans/runts, hyphenation dictionaries | Chromium supports `orphans/widows` but its line-breaker is first-fit; weaker justification |
| Drop caps | Package (e.g. `droplet`) or custom `place`/`box` | CSS `initial-letter` (limited) or float hack |
| Georgian + Latin shaping | HarfBuzz, font fallback list | Works |
| Bleed / trim / marks | Page size = trim + bleed; we place bleed art explicitly | Needs custom `@page size` + Paged.js marks |
| PDF standards | PDF/A and tagged PDF (UA); **no native PDF/X** | No PDF/X either |
| Risk | Younger ecosystem; template code is a new skill | Heavier, flakier, slower |

**Decision: Typst** as the single engine for interior, cover and Etsy edition. Typst is invoked as a subprocess with
JSON input (`typst compile --input data=... --font-path ...`), so the model can never inject Typst code (all text is
escaped/serialised through a content-block → Typst renderer we own). Paged.js stays documented as the fallback if M0
finds a blocking gap.

KDP does **not** require PDF/X — it requires a flattened, font-embedded PDF; Typst output satisfies that (**verify
in M0 by uploading a fixture to KDP's previewer**). Transparency/overprint are not used.

### 5.2 Spike gate (Milestone 0, before any other build)
Typst is not installed on this machine, so none of §5 has been executed yet. M0 builds a 40-page 6×9 fixture with:
mirrored margins, running head with chapter title, drop cap, callout box, TOC, 1 full-bleed image, Georgian and English
paragraphs, widow/orphan stress text; then checks with `pdffonts` (all embedded), `pdfinfo` (page boxes), `pdfimages -list`
(effective ppi) and a visual diff. **Exit criteria:** all of the above pass, otherwise switch to Paged.js with the same
content-block input (the content model is engine-neutral by design).

### 5.3 Template system
`Backend/src/services/bookStudio/typeset/templates/<family>/` — each family is a Typst package + `tokens.json`
(fonts, sizes, leading, baseline grid, colours, callout styles, chapter-opener style):
`nonfiction-classic`, `nonfiction-modern`, `self-help-workbook`, `children-picture`, `fiction-serif`, `planner-grid`.
Template picks are made from `styleBible.formatting` by an admin choice (not by the model).

Typography defaults (editable per template): text 10.5–11.5 pt serif on 14–15 pt leading, justified with hyphenation,
widow/orphan cost high, chapter openers on recto, blank-verso handling, running head = chapter on verso/book title on recto
(none on opener pages), folio at foot, front-matter roman numerals/body arabic, back-matter (about, other books, QR link).

### 5.4 Build outputs
| File | Content | Engine inputs |
|---|---|---|
| `interior-kdp-print.pdf` | trim (+0.125" bleed top/bottom/outside **only if any element bleeds**), embedded fonts, 300-dpi images, even page count, no hyperlinks needed | `mode=print` |
| `cover-kdp-wrap.pdf` | back + spine + front, 0.125" bleed all four sides, spine text rules, barcode zone | `mode=cover`, final page count + paper |
| `book-etsy-digital.pdf` | screen-optimised: RGB, images re-encoded ≤ ~150–200 ppi, front cover as page 1, clickable TOC and links, bookmarks, page size = trim (no bleed/gutter asymmetry), small file size | `mode=screen` |
| `book-kindle.epub` *(optional, M6)* | reflowable EPUB3 from the same content blocks — the brief mentions Kindle but lists no ebook file; **a fixed-layout PDF is a poor Kindle file**, so this is proposed as an explicit extra | content blocks only |
| `listing-kit.json` | see §9 | — |

Page-count loop: typeset → get final page count → pad to KDP-valid even count (blank pages inserted before back matter,
never mid-chapter) → recompute gutter tier & spine → typeset again until stable (max 3 iterations; the gutter tier can
change the page count, so the loop is mandatory).

---

## 6. Consistent illustrations

### 6.1 Locked visual guide (`visualGuide.json`, frozen at admin gate #1)
Palette (hex, with roles), art direction paragraph, line weight/texture rules, lighting, camera/framing vocabulary,
negative prompts, **character sheets** (name, fixed descriptors, signature colours, reference image keys), recurring
props/locations, banned elements (text in image, logos, real-person likeness, banned-IP list).

### 6.2 Generation method
1. **Style samples → approval:** 3 candidates for one hero spread; admin picks; chosen image becomes the reference
   (existing `bookStyleSamples` pattern).
2. **Character sheets:** generated once per recurring character (turnaround + expression set) and stored as reference images.
3. **Per-illustration call:** prompt = visual guide + scene description + character descriptors, **plus reference images
   through the image-edit endpoint** (`toFile`, as `azureImageService` already supports) for characters/style.
4. **Scene QA** (reuse `bookSceneQaService` idea, vision mini-model): character on-model, palette match, no text/artefacts,
   hands/anatomy, safe-for-children check; ≤2 auto-retries, then flag to admin.
5. **Text never baked into images** — all lettering is typeset (consistent, editable, translatable).

### 6.3 300 DPI reality check (important)
Placed size × 300 = required pixels. gpt-image-2 produces ≤ 2048×3072 per call (existing code).
| Placement | Needed px @300 | Native from one call | Result |
|---|---|---|---|
| 6×9 full-page + bleed (6.125×9.25) | 1838×2775 | 2048×3072 ✅ | true 300+ ppi |
| 5.5×8.5 / 8.5×8.5 | 1688×2625 / 2588×2588 | ✅ / ⚠ 2048 → ~241 ppi | upscale |
| 8.5×11 + bleed (8.625×11.25) | 2588×3375 | ⚠ ~237 ppi | upscale |
| Cover front panel (6×9 trim) | 1838×2775 | ✅ | fine; the wrap is composed, never generated whole |
Policy: the preflight reports **effective ppi at placed size**, not file metadata. Where native is short, use Lanczos
upscaling with `sharp` (productAgent already upscales 2048→4800 this way) and mark the asset `upscaled: true`; it passes
KDP's file check but adds no detail, so the template should keep illustrations smaller than full-bleed on large trims, or
we accept ~240 ppi on 8.5×11 full-bleed art (KDP warns below 300 — **admin-visible, not silent**). A GPU super-resolution
step is an optional later upgrade, not planned now.
All raster art is delivered as sRGB JPEG/PNG; KDP converts to CMYK — the validator warns on saturated colours outside a
rough CMYK gamut estimate (neon cyan/green).

### 6.4 Cover art
4 candidates → admin picks → typographic cover set in Typst over the art (title/author never baked into the AI image).
Back cover: blurb, review-style hook (never fake reviews), author line, barcode zone. Front/back/spine share one palette token set.

---

## 7. KDP & Etsy compliance

### 7.1 Interior
- Trims: `6×9`, `8.5×11`, `8.5×8.5`, `5.5×8.5` in; presets in one `kdpSpecs.ts` (single source of truth, unit-tested).
- Bleed: when enabled, page = trim + **0.125" top, bottom and outside** (width +0.125, height +0.25); **no bleed on the gutter side**.
- Inside (gutter) margin by final page count **(verify)**: 24–150 pp **0.375"** · 151–300 **0.5"** · 301–500 **0.625"** ·
  501–700 **0.75"** · 701–828 **0.875"** (the brief lists the first three; the last two are KDP's published tiers for very long books — corrected in the A0 review).
  Other margins ≥ 0.25" (≥ 0.375" with bleed) — templates use larger, typographic margins (≥ 0.5" top/bottom/outside).
- Page count: KDP paperback min 24 / max 828 (**black ink on cream paper: 776**) **(verify)**; even; blank pages are allowed but counted.
- Fonts embedded and subset; images ≥ 300 ppi effective (or flagged); no layers/forms/JS; RGB or CMYK fine; PDF 1.4–1.7.

### 7.2 Full-wrap cover
```
spine      = pageCount × paperThickness            // white 0.002252, cream 0.0025, premium colour 0.002347 (in/page)
coverWidth = bleed + backTrimW + spine + frontTrimW + bleed     // bleed = 0.125 in
coverHeight= bleed + trimH + bleed
```
Spine text only when `pageCount ≥ 79` **(verify)**; below it the spine is solid colour/art, no type. Safe zone: all text ≥ 0.125"
inside trim (≥ 0.25" recommended, template default 0.375"); spine text ≥ 0.0625" clear of each spine edge. **Barcode zone:**
a 2.0" × 1.2" clear rectangle at the back cover's bottom-right, inset per KDP's template (verify offset), filled with
a plain white box in the PDF so KDP's ISBN label prints cleanly; a validator rule forbids any non-background object there.
(Hardcover case-laminate covers have different wrap dimensions; the brief says paperback/hardcover — **hardcover cover
geometry is a separate spec, scheduled in M6, not assumed equal to paperback**.)

### 7.3 Preflight validator (`bookStudio/preflight/`), blocks `READY` on any `ERROR`
Runs on the *produced PDFs*, not on our intent. Tooling: `pdf-lib` (page boxes, already a dependency) + poppler utilities
or `mupdf`/`pdfjs-dist` in the image for fonts/images (decide in M0; **no network, no shell interpolation of user data**).
| Rule | Severity |
|---|---|
| Page size equals trim (+bleed per rule); every page same size | ERROR |
| MediaBox/BleedBox/TrimBox consistent | ERROR |
| Page count within limits, even, equals value used for spine & gutter | ERROR |
| Gutter margin ≥ tier for the final count; outer/top/bottom margins ≥ minimum (measured from content bbox via test render) | ERROR |
| All fonts embedded (and subset) — none "Type 3 / not embedded" | ERROR |
| Effective ppi < 300 (<200 = ERROR for print; 200–299 = WARN with list) | ERROR/WARN |
| Cover: dimensions = calculated from final page count + paper (± 0.01") | ERROR |
| Cover: spine text absent if < 79 pp; spine text inside spine with clearance | ERROR |
| Cover: barcode zone empty & correctly placed | ERROR |
| Cover: live text inside safe zone; art reaches bleed on all 4 sides | ERROR |
| No transparency/forms/JS/encryption; file size < KDP limit (650 MB) | ERROR |
| Etsy PDF: has cover page 1, bookmarks/TOC links resolve, size ≤ ~20 MB (Etsy file limit is 20 MB per file **(verify)**), 5 file max | ERROR |
| Content: banned-IP hit, unresolved claim, empty chapter, placeholder text (`TODO`, `lorem`) | ERROR |
| Low-content/duplicate heuristics (very repetitive pages, near-empty interior) | WARN |
Test oracle: the validator is unit-tested against **KDP's own cover template calculator values** for ≥ 10 (trim, pages, paper)
combinations and against deliberately broken fixtures. A fixture that KDP's previewer accepts is the M0/M3 acceptance proof.

### 7.4 Etsy specifics
Digital download listing: PDF file(s) + listing images (mockups), 13 tags (≤ 20 chars each) **(verify)**, title ≤ 140 chars,
category, "digital item" + AI-disclosure flag, licence/personal-use text (reuse `listingText.ts` fixed paragraphs).
We only produce the files and the kit; upload stays manual until the owner approves an Etsy API integration.

---

## 8. Unit economics & controls

### 8.1 Estimated cost per book **(est.)**
Assumptions: full-tier text $2.5 in / $10 out per M tokens, mini $0.15 / $0.6 (same defaults as `productAgent/ai.ts`);
gpt-image-2 high quality 2048×3072 ≈ **$0.20/image** (`$30/M` output tokens × ~6.5k tokens + input). The existing children's-book
product measured 2.3–6.8 ₾/book on its cheaper settings, so **M0 must re-measure the real per-image cost with `RunCost`**
and replace these figures.

| Genre | Text | Images | Total (est.) | Credits at $0.0128 |
|---|---|---|---|---|
| Non-fiction / self-help, ~40k words, 12 chapters | ≈ $4 (plan $0.3, draft $1.5, 2 edit passes $1.6, QA/embeddings/listing $0.4) | 14 illus. × 1.3 retries + 4 covers ≈ 22 × $0.2 = $4.4 | **≈ $8.5** | ≈ 665 |
| Children's illustrated, 32 pp | ≈ $1.2 | 32 × 1.4 + 6 sheets + 4 covers ≈ 55 × $0.2 = $11 | **≈ $12** | ≈ 960 |
| Workbook / planner, 120 pp | ≈ $1.5 | few art pieces + procedural pages ≈ 6 × $0.2 | **≈ $3** | ≈ 235 |
| Fiction, ~60k words | ≈ $7 | 10 + covers ≈ 14 × $0.2 = $2.8 | **≈ $10** | ≈ 765 |
Typesetting, preflight, mockups (sharp compositing) cost no AI spend. Cost drivers to control: image retries, edit passes,
resolution (use 1024-wide drafts for QA, final resolution only after approval — roughly halves image spend).

### 8.2 Controls (all enforced in code, per book and per day)
- `spendCapUsdMicros` per book (default $15) and a daily admin cap (reuse `productAgent/settings.ts` spend summary pattern);
  the runner refuses a paid call that would cross the cap and moves the book to `PAUSED_BUDGET`.
- Preview-then-final: cheap model/size for outline, drafts and image candidates; premium only after the gate.
- Per-stage max attempts; every attempt costs a ledger row; kill switch setting (`bookStudioEnabled`).
- Prompt-injection hygiene: admin brief and any imported reference text are **data**, delimited and never allowed to change
  system rules (CLAUDE §4); model output is parsed by Zod schemas and rendered to Typst through an escaper.

### 8.3 If offered to users (credits)
Standing rule (2026-12-15): show remaining credits and exact cost before the action; credits = `ceil(compute_usd / 0.0128)`
(≥ 85% margin after ~3% fees); top-up pack $5 = 45 credits; keys added to **both** `creditCosts.ts` files.
A full book is hundreds of credits, far above the monthly allowance, so the recommendation is **a fixed-price "Book Studio"
package** (price ≥ cost ÷ 0.15 ⇒ ≈ $57 for a non-fiction book at est. $8.5; priced from measured cost + a safety factor for
retries), with stage-level credit spending only for re-generations (new chapter draft, new illustration, new cover set).
Suggested keys: `book-studio.research` (~10), `book-studio.outline` (~25), `book-studio.chapter` (~25 each),
`book-studio.illustration` (16 per 2048×3072 image ≈ $0.20), `book-studio.cover-set` (~65), `book-studio.typeset` (0).
Provisional — re-derive from the measured ledger. Phase 1 ships **admin-only with no credits**, as asked.

---

## 9. Listing kit (`listing-kit.json`)
`seoTitle`, `subtitle`, `seriesName?`, `description` (HTML subset KDP accepts), `backCoverBlurb`, `authorBio`,
`kdpKeywords[7]` (each ≤ 50 chars, no repeated title words, no trademarked terms), `kdpCategories[2–3]` (BISAC suggestions),
`etsyTitle`, `etsyTags[13]`, `etsyDescription` (from `listingText.ts` blocks), `priceSuggestions`, `aiDisclosure`,
`ageRange/readingLevel`, `mockups[]` (cover on flat-lay/desk/shelf images composited with `productAgent/mockups.ts`; a
"3D" book render is produced by a deterministic sharp perspective/shadow compositor — a true 3D render engine is **not**
added; front cover + spine + page-edge shading is enough for listing images). Claims in the blurb are validated against the
manuscript (no promised content that is not in the book) and against the banned-IP/trademark list.

---

## 9A. Multi-language support (`EN` / `KA`)

### 9A.1 Language selector (admin creation form)
- First field of the "New book" form: **Book language — `English (EN)` | `Georgian (KA)`** (reuses the existing `BookLanguage`
  enum from `BookProject`; stored on `AuthorBook.language`, **locked after the S1 gate** because outline, style bible and
  typography all depend on it).
- The selector drives a `LanguageProfile` (one config object per language, `bookStudio/languages/{en,ka}.ts`) that selects
  prompts, editorial passes, lexicons, typography tokens, hyphenation, listing-kit rules and target channels. Adding a language
  later = adding one profile + fonts, not new pipeline code.
- The form shows the channel consequences immediately (below). UI strings in `Frontend/public/locales/{en,ka}/` per project rules.

| | `EN` | `KA` |
|---|---|---|
| Target channels | **Amazon KDP (paperback/hardcover/Kindle) + Etsy** | **cdc.org.ge store + Etsy** |
| KDP | full bundle | **Amazon KDP does not natively support Georgian publishing** (**verify** against KDP's current language list) — the form shows a warning banner; `interior-kdp-print.pdf`/`cover-kdp-wrap.pdf` stay available as plain print-on-demand files (e.g. other printers) but the KDP preflight is marked "not applicable — channel unsupported" and KDP keywords/categories are not generated |
| Etsy | listing in English | listing text in Georgian **+ an English listing field** (Etsy buyers search in English; **verify** Etsy's language/translation options and that Georgian-only digital listings are allowed) |
| cdc.org.ge | optional | primary: published through the existing `DigitalProduct` flow (`productAgent/publish.ts`), Georgian listing sections via `listingText.ts` |
| Voice target | modern, publication-grade contemporary English, natural voice, zero AI-cliché filler | pure modern **literary Georgian**, reads like a strong contemporary Georgian author, no translationese |

### 9A.2 `EN` mode
Everything in §3–§9 applies as written. Language-specific parts: the English cliché/filler lexicon, an English style-bible
section (US vs UK spelling chosen once and enforced by a deterministic spelling-variant checker), KDP-oriented keyword/title rules
(§9), serif book faces from the Latin font set.

### 9A.3 `KA` mode — native-first pipeline (hard rule)
- **Every creative stage runs natively in Georgian:** market brief wording, audience, outline, **style bible**, chapter drafting,
  editorial passes and the blurb are generated with Georgian instructions *and* Georgian examples in the prompt. The pipeline
  **never drafts in English and translates**; `AuthorBookStage` records the generation language per call and a guard rejects a KA
  book if a creative stage's prompt/output language is not `ka` (detected by script ratio, below).
- Allowed exceptions: internal machine metadata (JSON keys, stage names), Latin-script proper nouns/brand terms that belong in the
  text (kept consistent through the name registry with a Georgian transliteration mapping), and the English field of the Etsy listing.
- The **style bible for KA** adds: register (modern literary, not bureaucratic/Soviet-calque), person/formality policy
  (singular formal vs informal address), dialect-neutral standard Georgian, spelling of foreign names/terms, quote and dash
  conventions, banned calque patterns, preferred native equivalents for the common loan-heavy vocabulary of the genre.
- **Model risk:** Georgian generation quality of the available Azure models is lower than English and its token cost is higher
  (§9A.6). M0 therefore includes a **blind sample test**: 1 chapter per candidate model/prompt strategy, rated by a native
  Georgian reader (the owner or a designated editor) on grammar, naturalness, register and calques **before** KA is enabled.
  If no model passes, KA stays at "outline + draft assistance" with a mandatory human rewrite, and the doc/UI says so.

### 9A.4 Mandatory Georgian Literary Editor pass (Stage 3, `KA` only)
A separate pass after the structural/line editors and **before** the originality gate; the chapter cannot reach admin gate #2
without it. It is a dedicated model call with its own system prompt (Georgian-language linguistic-editor persona, rules and
a worked example set) plus deterministic checks that do not depend on a model:

**Model-based linguistic review (structured JSON findings per sentence: `span`, `category`, `severity`, `suggestion`):**
1. **Grammar & morphology:** word formation, preverbs, noun/adjective forms, postpositions and their required cases.
2. **Case & argument agreement:** the Georgian case system — nominative / ergative (narrative) / dative with the correct
   case frame for each verb class and series (e.g. the ergative subject in the aorist series of transitives, dative subject in
   the perfect/inversion verbs), agreement of object/subject markers on the verb, plural and adjective agreement.
3. **Verb conjugation / screeves:** tense–aspect–mood series (present, imperfect, future; aorist, optative; perfect, pluperfect…),
   consistent tense across a passage, correct preverb for aspect, version vowels, person/number markers.
4. **Natural syntax:** word order and information structure natural to Georgian, no English-style heavy front-loaded subordination,
   no unnatural passive/nominalised chains, sentence-length rhythm varied.
5. **Calque elimination:** English and **Russian** calques/translationese (literal idioms, "აქვს ადგილი"-type filler constructions,
   Russian-influenced phrase structures and officialese, over-use of "ხდება/ხორციელდება" abstract verbs), replaced with native phrasing.
   A maintained **calque lexicon** (`languages/ka/calques.json`: pattern → native alternatives, owner-editable) feeds both the prompt
   and the deterministic scan.
6. **Register & style-bible compliance** (formality, address form, consistency of names/terms), plus Georgian AI-filler patterns
   (generic motivational openers, stacked abstractions).

**Deterministic checks (unit-tested, run on every chapter):**
- **Script purity:** each paragraph's Mkhedruli share; unexpected Latin/Cyrillic runs outside the name registry are errors
  (catches language leakage and Russian words).
- Unicode hygiene: NFC normalisation, no stray Mtavruli/Asomtavruli/Nuskhuri characters unless intended, no mixed look-alike
  characters, correct Georgian quotation marks („ “) and dashes, no double spaces, consistent number/date formats.
- Calque-lexicon hits per 1k words ≤ threshold; repeated-sentence-opener and sentence-length-variance metrics (as EN).
- **Spellcheck** with a Georgian Hunspell-class dictionary if a suitable one is available and licence-compatible (**verify in M0**);
  if not, the model pass carries spelling and unknown words are listed for human review rather than silently accepted.

**Loop:** findings → the editor rewrites only flagged spans (not the whole chapter, to avoid drift) → deterministic checks re-run →
max 2 cycles → unresolved items go to the admin gate with the Georgian findings shown. **A native-speaker human read is a required
gate for any KA book before it is published** (the editor pass reduces errors; it does not certify literary quality — see §11).
Prompt-injection hygiene is unchanged: manuscript text is data.

### 9A.5 Georgian typography (typesetting + both PDFs)
- **Fonts (all SIL OFL, embeddable):** body **Noto Serif Georgian**; headings/callouts/UI-like elements **FiraGO** or **Noto Sans
  Georgian** (template token, pick one per template). Latin fallback inside Georgian books (names, numbers, URLs): a matching serif
  Latin (e.g. Noto Serif / the existing `@fontsource` Latin faces) so mixed runs have equal x-height. Declared as a Typst font
  *list* per role so each glyph falls back correctly (same idea as `bookPdfService.ts` per-script runs).
- **Static instances, not variable fonts:** Noto Serif Georgian and FiraGO are shipped as static `.ttf/.otf` (Regular, Italic if
  available, Bold, SemiBold) bundled in the backend image under `Backend/assets/fonts/` with their OFL texts (`woffToSfnt.ts` can
  convert existing `@fontsource` woff files; check the optical-size/weights actually present). Preflight asserts **every Georgian
  glyph in the PDF comes from an embedded font** (no fallback to system fonts).
- **Mkhedruli text with Mtavruli headings:** modern Georgian text is unicameral; Mtavruli (U+1C90 block) exists for all-caps style
  headings and is supported by Noto Serif/Sans Georgian. Template tokens: `headingCase: none | mtavruli` (default `none` for body
  and chapter titles; `mtavruli` only where the design wants caps), applied explicitly in the renderer — never by blind
  `upper()` — and covered by a glyph-coverage test.
- **Metrics:** Georgian has no ascenders/descenders in the Latin sense and reads larger at the same point size — templates use
  ~10.5–11 pt body with ~1.45–1.55 leading (vs 1.3–1.4 for Latin), slightly looser tracking in small caps-style headings.
- **Hyphenation & justification:** Typst ships no verified Georgian hyphenation patterns (**verify in M0**), so the KA templates
  default to **justified text only with soft hyphens inserted by our own rule-based Georgian syllabifier** (syllable boundaries are
  regular: CV structure, consonant clusters kept) at U+00AD, or fall back to ragged-right if the river/gap metric of the fixture
  exceeds threshold. The syllabifier is unit-tested; widow/orphan costs apply as in EN.
- **Shaping:** no complex shaping needed for Georgian, but verify kerning/GPOS presence in the chosen fonts; quote marks „ “ and
  guillemets per style bible; Georgian numerals are Latin digits; punctuation spacing handled in the renderer.
- Covers: title/author set in Typst (not baked into AI art) with the heading font; spine text in Georgian obeys the same ≥ 79-page
  rule; barcode zone logic unchanged. Digital PDF embeds the same fonts (subset) and keeps text selectable/searchable with a
  correct `ToUnicode` map (preflight check: copy-paste of Georgian text from the PDF yields the original Unicode string).
- **M0/M2 acceptance for KA:** the 40-page fixture is built in Georgian *and* English with identical template tokens; PDF text
  extraction round-trips; fonts embedded; visual proof reviewed by the owner (and printed proof before first publication).

### 9A.6 Cost, listing kit and controls for `KA`
- **Token cost multiplier (est.):** Georgian text tokenises far worse than English (roughly 3–5× tokens per word on current OpenAI
  tokenizers — **measure in M0**). Text cost in §8.1 therefore scales ≈ 3–4× for KA: non-fiction ≈ **$12–16 text + $4.4 images ≈
  $16–20** per book, i.e. ≈ 1,250–1,560 credits at $0.0128 — still dominated by text, unlike EN. The extra Georgian editor pass adds
  ≈ $1–3. The spend cap default for KA books is raised accordingly (default $30) and the cost preview on the form uses the KA multiplier.
- **Listing kit (`KA`):** `listing-kit.json` gets a `language` field and per-language blocks: Georgian SEO title/description/tags for
  cdc.org.ge and Etsy, an **English Etsy title/tags/description** generated *natively from the book brief* (not machine-translating
  the Georgian text), no KDP keyword/category block (omitted, with reason), `aiDisclosure` in both languages.
- **Originality/embeddings:** `text-embedding-3-small` is multilingual, so the cross-book similarity check works for Georgian; the
  n-gram check uses grapheme-aware tokenisation (no Latin word-boundary assumptions); the cliché/filler lexicon and banned-IP list have a
  Georgian counterpart (transliterated and Georgian-script names of famous characters/franchises).
- **Admin UI:** language chip on every book; KA books show the "KDP not supported" banner, the native-reader review gate and the
  Georgian editor findings tab. Credits (if ever offered) use the KA-multiplied cost.

---

## 9B. Independent Publishing & Transmedia Studio (scope extension, 2026-12-15)

The agent is no longer "a book generator inside the Digital Market". It is a **standalone, modular studio** with its own admin
workspace, data, queue, cost ledger and kill switches. Earlier sections describe the *Book Engine* module; this section adds the
studio shell, the shared Bible and three more modules. **Naming:** the working name `bookStudio` used in §1–§9A becomes
`bookStudio` everywhere (`Backend/src/services/bookStudio/`, `routes/admin/bookStudio/`, `/admin/book-studio`, credit keys `book-studio.*`).

### 9B.1 Modules

```
                       ┌──────────────────────── /admin/book-studio (own admin workspace) ────────────────────────┐
                       │ Projects · Research · Bible · Manuscript · Illustrations · Exports · Marketing · Audio ·  │
                       │ Film · Costs & Caps · Settings                                                            │
                       └───────────────┬───────────────────────────────────────────────────────────────────────────┘
                                       │ one project = one Bible (single source of truth)
                  ┌────────────────────▼─────────────────────┐
                  │  Story & Character Bible  (bible.json)    │  versioned, hashed, locked at gates
                  └─┬──────────┬───────────┬───────────┬──────┘
         Module 1 ──┘  Module 2 ┘  Module 3 ┘  Module 4 ┘
   Book Engine (A)   Marketing & Mockups (B)   Audiobook Studio (C)   Film Studio (D)
   research→write→   3D mockups, Etsy gallery,  TTS, casting, ACX-spec  characters→screenplay→
   edit→art→typeset  A+ banners, social         mastering, MP3/M4B      keyframes→video→assembly
   →KDP/Etsy export
```

**Independence rules (enforced, not just documented):**
1. Own code root `Backend/src/services/bookStudio/`, own routes `routes/admin/bookStudio/` mounted at `/api/admin/book-studio`, own Prisma
   tables prefixed `Studio*`, own blob prefix `book-studio/<projectId>/`, own settings row (caps, kill switches per module) and own cost ledger.
2. **No imports from `productAgent/*`** (Digital Market agent). Shared low-level helpers (`RunCost`, `azureImageService`, `callTextModel`,
   `privateBlobStorage`, `azureSpeechService`, Sora client) are consumed from their existing homes or extracted once to a neutral
   `services/shared/` — never by reaching into the other agent. A lint/test rule (`import/no-restricted-paths`) fails the build on a violation.
3. **One-way bridge to the store:** an explicit "Send to Digital Market" action calls an adapter that creates a `DigitalProduct` draft
   (reusing `publish.ts`'s *public* function once exposed). The studio works with the bridge removed; the Digital Market agent is unaware of the studio.
4. **Module registry:** each module implements `StudioModule { key, requiredBibleParts, estimateCost(input), run(stage), validate(output) }`
   and registers itself. Modules communicate **only through the Bible and `StudioAsset` rows**, never by calling each other, so a module can be
   disabled, replaced (another TTS vendor, another video model) or shipped later without touching the rest.
5. Auth: `requireAdmin` + per-module enable flags in `StudioSettings`; every mutating action writes an audit row (who/what/cost).
6. Jobs: DB-backed queue (rows, not in-memory arrays) with the product agent's pattern — one heavy job at a time per worker, resume sweep on
   boot, idempotent stage keys. Film/audio render jobs may later move to a separate worker container (like the stems GPU worker) without API changes.

### 9B.2 Dedicated admin console (`/admin/book-studio`)
URLs `Frontend/pages/admin/book-studio/**`; UI `Frontend/src/components/bookStudio/`; client `Frontend/src/services/bookStudioService.ts`;
strings in `Frontend/public/locales/{en,ka}/bookStudio.json` (project rules; ka and en parity).

| Tab | Controls (granular, per project) |
|---|---|
| **Projects** | create (genre, **language EN/KA**, trim/paper, modules to include), status board per module, spend vs cap, archive; clone-as-new-edition |
| **Research** | run/refresh brief, niche picker, banned-IP list editor, source-tier label (§3.1) |
| **Bible** | structured editor for world, style guide, characters (forms, not raw JSON), reference-sheet gallery, **lock/unlock**, version history + diff, "what is now stale" list |
| **Manuscript** | outline editor, per-chapter draft/regenerate/edit, editorial & originality reports, Georgian editor findings (KA), approve/reject gates |
| **Illustrations** | per-image prompt preview, regenerate, QA verdict, ppi panel, swap/upload own art |
| **Exports** | typeset & preflight runs, KDP/Etsy bundle download, preflight report, page-count/spine readout, proof checklist |
| **Marketing** (B) | mockup pack, Etsy gallery, A+ banners, social set; per-asset regenerate; caption/copy editor |
| **Audio** (C) | voice casting table mapped from Bible, sample lines, per-chapter render/re-render, loudness report, ACX checks |
| **Film** (D) | character sheets, screenplay, shot list, storyboard keyframes, clip render status, timeline assembly, preview player |
| **Costs & Caps** | ledger by module/stage/attempt, projected cost before every paid action, caps (§9H), kill switches |
Every paid button shows its **estimated cost before the click**; every module tab works on a stale-aware basis (a banner lists assets built
from an older Bible version).

## 9C. Story & Character Bible (`bible.json`) — the single source of truth

### 9C.1 Why and what "consistency" means
Every module reads the Bible; no module keeps its own copy of a character description, palette or voice. This gives **single-source,
versioned consistency**: the same text, the same locked reference images and the same voice mapping are injected into every prompt.
It does **not** make image/video models perfectly deterministic — visual consistency stays statistical — so each module also has an automated
check against the Bible (vision QA against the sheet, name registry lint, voice mapping check) and a human gate. The plan therefore promises
*enforced use of one canon plus QA*, not literally 100% identical pixels.
Non-fiction projects use the same container with a lighter profile (author persona, framework/terminology registry, case-study cast, visual
style); the `characters[]` array may be empty.

### 9C.2 Structure (Zod schema in `Backend/src/schemas/bookStudioBible.ts`, `schemaVersion` field)
```
bible {
  meta        { projectId, language, genre, schemaVersion, bibleVersion, contentHash, lockedParts[] }
  premise     { logline, uniqueClaim, audience, tone, themes[], rating/ageRange }
  world       { rules[], locations[{id,name,description,visualRef?}], timeline[], glossary[], tech/magic limits[], dos & don'ts }
  style       { voice & register (per language), banned phrases, name registry (+ KA transliterations), quote/dash conventions }
  visual      { palette[{hex,role}], artDirection, linework/texture, lighting, camera vocabulary, negativePrompts[], bannedElements[],
                typography tokens, filmLook {aspect, grade, lens}, approvedStyleSample keys }
  characters[] {
    id, name, aliases[], role, ageStory, ageAppearance, pronouns?,
    physical   { height, build, face, hair, eyes, skin, distinctiveMarks[] },
    wardrobe   [{ id, context, description, colors[] }]           // outfit sets per scene context
    personality{ traits[], motivations, flaws, arc, relationships[{characterId,type}] },
    speech     { register, tics, vocabulary level, sample lines (in book language) },
    voice      { language, gender, ageRange, timbre, pace, pitch, accent, emotionRange,
                 providerMap{ azureVoice, ssmlStyle, fallbackVoices[] }, sampleLine, approvedSampleKey },
    visualRef  { prompt (canonical), sheetKeys{front,side,back,expressions[]}, referenceImageKeys[], seedNotes, lockedAt, qaScore }
  }
  assets      { styleSamples[], characterSheets[], locationPlates[] }            // pointers (blob keys), not blobs
}
```
Prisma (plan only, with the §2.1 tables): `StudioProject`, `StudioBible` (current JSON + version + hash), `StudioBibleVersion` (immutable snapshots),
`StudioCharacter` (normalised columns for search and joins: id, name, role, visual lock state, voice map), `StudioAsset` (every generated file with
`bibleVersion`, `bibleHash`, `kind`, `moduleKey`, `sourceStage`, pixel/duration metadata), `StudioStageRun` (§2.1 `AuthorBookStage`, renamed),
`StudioCostEvent`, `StudioSettings`. The earlier `AuthorBook*` names in §2.1 map 1:1 onto these (rename at implementation).

### 9C.3 Lifecycle and rules
1. **Draft** from the market brief + outline (Stage 1 creates the first Bible; admin edits in the Bible tab).
2. **Visual lock:** after character sheets are approved (§6.2 / §9F) each character's `visualRef` is locked; locked fields cannot be changed
   by a model, only by an admin "unlock" that marks every dependent asset `STALE` (like `pdfStatus` in `BookProject`).
3. **Versioning:** each edit = new `bibleVersion` + hash; every asset stores the version it was built from; a module may rebuild only stale assets.
4. **Prompt assembly is code, not model:** a `BibleContext` builder emits the exact prompt fragments for text/image/voice/video from the Bible,
   so wording never drifts between modules; a unit test asserts every module's prompts contain the character's canonical descriptor.
5. **Guards:** name-registry and banned-IP checks run on every module's input and output; reference images are the only way a character's
   look enters image/video calls (descriptors + image refs together).
6. The Bible is private (blob + DB, admin only); it is never sent anywhere except the Azure endpoints already in use.

## 9D. Module 2 — Visual Marketing & Mockup Generator (Phase B)

**Principle:** the cover and every word on a marketing image are **composited from the real cover file and typeset by our renderer** — an image
model never redraws a cover or lettering (it garbles text and invents covers). AI is used only for *empty scene plates* and optional background art.

### 9D.1 3D mockups
- **Renderer:** an offline **Three.js scene rendered in headless Chromium (Playwright)** in a separate worker job (the Frontend already carries
  Playwright; the Backend image does not, so this runs as its own container or script — decide in M0-B). Real geometry from the *actual* book:
  trim size, **spine width from the final page count and paper type** (§7.2), cover texture = the real front/spine/back crop of `cover-kdp-wrap.pdf`
  (rasterised), page-block edge texture, hardcover board thickness/rounded spine variant. Deterministic lighting presets and soft contact shadows.
- **Outputs (PNG, transparent + on-scene):** paperback 3/4 view, hardcover 3/4 view, stack of 3, front-flat, spine close-up, **open-spread interior preview**
  (two real interior pages from the typeset PDF, rasterised, with curvature and gutter shadow), **tablet/e-reader mockup** (cover or interior page on a device
  frame, device frames are our own vector art — no vendor trademarks), and **lifestyle staging**.
- **Lifestyle scenes:** a reusable library of empty scene plates (desk, shelf, cafe table, nursery, reading nook, bedside) generated once with gpt-image-2
  and stored (same approach as `productAgent/mockups.ts`, library target per kind); the rendered book is composited with matched shadows/perspective using
  `sharp`. Cost is paid once per library, not per book.

### 9D.2 Marketplace asset pack
| Asset | Spec (**verify** current marketplace rules) | Content |
|---|---|---|
| **Etsy gallery, 10 images** | 4:3, ≥ 2000 px wide (target 3000×2250), sRGB | 1 hero cover mockup · 2 paperback+hardcover pair · 3–4 inside pages (open spread, chapter opener) · 5 key benefits (typeset icons + short lines) · 6 what's included/file formats · 7 dimensions & page count · 8 lifestyle scene · 9 "how to use / who it's for" · 10 digital-download instructions/licence note |
| **Amazon A+ Content (books)** | Author Central A+ module image sizes (e.g. standard header ~970×600, ~970×300 banners) | brand/series header, 3–4 benefit panels, author bio panel, comparison/chapter-preview strip; copy limited per module |
| **Social set** | 1080×1920 (Reels/Stories), 1080×1080, 1080×1350 | cover reveal, quote card from the manuscript (checked as original text), chapter teaser, "launch" card; optional 6–10 s page-flip clip assembled with ffmpeg from the 3D renders |
| **Copy** | from `listing-kit.json` | titles, benefit bullets, captions, hashtags per platform, in the book's language (KA: cdc.org.ge + Etsy, English Etsy field generated natively) |

Rendering of text/graphics: HTML/CSS templates rasterised by the same headless Chromium (or Typst for typographic panels), brand tokens from the Bible
`visual` + `typography`. Every asset records which Bible version and which cover/interior PDF hash it came from; a new cover invalidates the pack.
**Honesty rules in copy:** no fake reviews, no claims the manuscript doesn't support, no sales numbers, AI-disclosure line where the marketplace requires it.

## 9E. Module 3 — Audiobook Studio (Phase C)

### 9E.1 Pipeline
1. **Narration script** from the approved manuscript: normalise (numbers, abbreviations, URLs, footnotes → spoken forms), strip layout-only content
   (figure captions optional), tag **dialogue vs narration and speaker** (model pass keyed to the Bible's character ids; checked by a deterministic quote parser).
2. **Casting:** narrator + character voices. **Single narrator** (one voice, light variation) or **multi-voice**: each character's `voice` profile maps to
   a provider voice + SSML prosody (rate/pitch/style); unmapped characters fall back to narrator with a pitch shift. Admin hears 3 sample lines per voice
   (saved as `approvedSampleKey`) before the full render.
3. **Pronunciation:** project lexicon (names, terms, Georgian/Latin mixed words) as SSML phonemes/aliases; unknown-word report before rendering.
4. **Render** per chapter in ≤ provider-limit segments (reuse `speechSsml.ts` chunking), concatenated with natural pauses (paragraph/scene-break rules).
5. **Mastering** (ffmpeg, deterministic): trim, add room tone, loudness normalisation, peak limiting, MP3/M4B encoding, QC report.
6. **Chapter intros/outros:** opening credits, chapter titles, closing credits, a 1–5 min retail sample.

### 9E.2 Provider recommendation (TTS quality differs a lot by language)
| Language | Recommended | Notes |
|---|---|---|
| **EN** | **Azure Neural / HD voices** (existing `azureSpeechService`, same Azure billing) as default; Azure OpenAI TTS deployment as an A/B candidate | Many voices ⇒ real multi-voice casting; expressive styles via SSML |
| **KA** | **Azure `ka-GE` neural voices** (the platform already uses `ka-GE-EkaNeural`; **verify** whether a male voice such as Giorgi is available in our region) | Georgian choice is small (≈ 2 voices) ⇒ KA multi-voice is **limited to 2 distinct voices + prosody variation**; a non-Azure vendor with Georgian support (e.g. ElevenLabs — **verify** language coverage, quality, licence for commercial audiobooks) would be a **new vendor/cost = owner decision** and conflicts with the Azure-only billing rule |
Gate before enabling a language: a blind listening test (2 chapters) by a native speaker, same as the KA text gate in §9A.3. Phase C ships EN first; KA ships only if the voice passes the test. **Decision 4:** C0 starts with Azure `ka-GE`; the TTS layer is an adapter interface so another vendor can be added later without touching the pipeline.

### 9E.3 Export: chapter-split `.mp3` and `.m4b`, mastered to ACX/Audible technical specs (**verify against ACX's current audio submission requirements**)
| Property | Target |
|---|---|
| Container/codec | MP3, **192 kbps CBR, 44.1 kHz**, constant mono *or* stereo for the whole book (default mono) · M4B = AAC-LC in MP4 with **chapter markers** (ffmpeg) |
| Files | one file per chapter/section, opening credits and closing credits as separate files, retail sample (≤ 5 min), each file < 120 min |
| Loudness | **RMS −23 dB to −18 dB**, **true/sample peak ≤ −3 dBFS** (ACX measures RMS, not LUFS — QC measures RMS with `astats`, then gain-adjusts and applies a limiter; `loudnorm` alone is not enough) |
| Noise floor | **≤ −60 dB RMS** in silence; room tone (**0.5–1 s** head, **1–5 s** tail) is added from a clean synthetic/recorded room-tone loop, never digital zero |
| QC report | per file: RMS, peak, noise floor, duration, sample rate, bitrate, pass/fail; blocks `READY` on any fail |
**Important policy caveat:** ACX/Audible historically **does not accept synthetic (TTS/AI) narration through ACX submissions** (Audible has its own
virtual-voice programme — **verify the current terms**). The ACX-spec files are still the right target (human-narrator re-records, other retailers and
direct sale on cdc.org.ge), but the plan must not promise Audible distribution of AI-narrated titles. Spotify/Apple/Google programmes and their own
AI-narration rules are likewise to be verified before any upload; upload remains manual.
Storage: `book-studio/<id>/audio/{ch-01.mp3,…,book.m4b,qc.json}`; Etsy/cdc.org.ge sale of the audiobook uses the existing digital-download flow.

## 9F. Module 4 — AI Film / Video Adaptation Studio (Phase D)

Reuse: Sora 2 image-to-video client (`bookAnimationSora.ts`: 4/8/12 s clips, 1280×720, `input_reference` must match size), Ken Burns/ffmpeg
renderer + filter graph (`bookAnimationRenderer.ts`, `productAgent/video/render.ts`), cast sheets (`bookCastService.ts`), scene QA, original
generated music (`bookAnimationMusic.ts`, no licence issues), narration (`bookNarrationProviders.ts`), real Azure quotas as recorded for the Studio pipeline.

### 9F.1 Four stages, each an admin gate
1. **Character casting & consistency.** For each Bible character, generate a locked **Character Reference Sheet** from `physical` + `wardrobe` +
   `visual` style: front, 3/4, side, back, 6 expression portraits and per-wardrobe full-body. Generated with reference-guided calls; **vision QA**
   scores each view against the canonical descriptor and against the other views (same face/outfit) and rejects drift; admin approves → `visualRef` locked
   (§9C.3). Sheets made for illustrations in Phase A (§6.2) are reused and only extended — never regenerated.
2. **Screenplay & shot list.** Input: chosen chapters / "book trailer" / full short film + the Bible. Output (schema-validated JSON, then a readable
   screenplay view): scenes → shots with camera (shot size, angle, movement, lens), action, dialogue (speaker ids, in the book's language), narration,
   on-screen text, SFX/music cues, **duration per shot (snapped to 4/8/12 s clip lengths)**. Adaptation rules: faithful to the manuscript, no new
   named characters outside the Bible, banned-IP check, rating check. Trailer template: hook → inciting incident → montage → tagline/CTA (30–60 s).
3. **Storyboard keyframes.** One keyframe per shot (start frame; end frame optional for long moves), generated from **shot description + Bible visual
   guide + the locked sheets of every character in the shot + location plates** via image-edit with reference images. QA per keyframe (right characters,
   outfit/wardrobe set, palette, no stray text); cheap draft resolution first, final only after the admin approves the board. The board is the
   cost-control checkpoint: **video is never rendered for an unapproved board.**
4. **Video, voice & assembly.** Keyframe → clip via Sora 2 image-to-video (prompt = camera direction + motion; the keyframe is the identity anchor);
   a failed/blocked clip falls back to a Ken Burns move on the keyframe (existing behaviour, never fails the film). Voice: narration/dialogue are
   rendered by the **Audiobook Studio's voice engine using the same Bible voice profiles** (Module 3 voices ↔ Module 4 characters); music from the
   generated bed library; SFX from a small licensed/generated library. ffmpeg assembles: clip timeline, dialogue/narration on separate stems,
   ducked music, subtitles (ka/en SRT burned-in or sidecar), title/end cards typeset by the same renderer, export **MP4 (H.264/AAC, 1080p or 720p)**,
   vertical 9:16 cut for social on request.

### 9F.2 Honest limits (stated in the UI)
- **Face/outfit consistency across AI video clips is not guaranteed**; the identity anchor is the keyframe, and image-to-video can still drift over a
  clip. Mitigation: short clips (4 s), keyframe per shot, wide/medium shots preferred, close-ups only with a QA'd keyframe, auto-reject on vision drift score.
- **Lip-sync:** talking-head dialogue synced to our TTS is **not** promised. Default: dialogue is voice-over/off-screen or on non-face-visible shots;
  an optional lip-sync model is a later, separately costed decision (new vendor/GPU).
- Azure Sora quotas/latency are real limits (queue, retry/backoff); a 5-min film is hours of wall-clock, so the job is resumable per shot.
- **Rights:** characters/places must be original (banned-IP check); AI-video disclosure rules of each platform apply; no real-person likeness.

## 9G. Module cost model (est.; to be re-measured per module in its first phase) 

Unit assumptions: text/image as in §8.1; Azure Neural TTS ≈ **$16 per 1 M characters** (HD voices roughly 1.5–2× — **verify**); Sora 2 ≈
**$0.10 per second** of 720p video (**verify** the Azure price for our deployment); gpt-image-2 high ≈ **$0.20/image**.

| Module / deliverable | Driver | Est. cost per project | Notes |
|---|---|---|---|
| Phase A — Book Engine EN, non-fiction 40k words | §8.1 | **≈ $8.5** (+ Bible ≈ $0.5) | children's ≈ $12, workbook ≈ $3, fiction ≈ $10 |
| Phase A — Book Engine **KA** | token multiplier §9A.6 | **≈ $16–20** (+ Georgian editor ≈ $1–3) | |
| Phase B — Marketing & mockups | 3D renders + compositing (CPU), ≈ 3 AI "benefit" art images, copy | **≈ $1–2** per book; one-time scene-plate library ≈ $6 | |
| Phase C — Audiobook, 40k words ≈ 240k chars | TTS + dialogue tagging + mastering (CPU) | **≈ $4 (neural) – $8 (HD)**; multi-voice +$0.5; KA ≈ $4–5 | re-renders of a chapter cost its share only |
| Phase D — Book trailer 45 s | ~12 clips × 4 s ×1.5 retries ≈ 72 s ≈ $7 + keyframes ≈ 20 × $0.2 = $4 + sheets ≈ 6 × $0.2 + audio | **≈ $12–15** | |
| Phase D — Short film 5 min | ~75 clips × 4 s × 1.5 ≈ 450 s ≈ $45 + keyframes ≈ 90 × $0.2 = $18 + sheets/audio ≈ $5 | **≈ $65–75** | |
| **Full stack, one non-fiction book EN** (A+B+C, no film) | | **≈ $14–18** | + trailer ≈ $27–33 |

Credits (if ever offered to users): `ceil(compute_usd / 0.0128)`, price/visible-cost rules unchanged (§8.3). Audiobook and film are far above
the monthly allowance; they stay **admin-only** or become fixed-price packages priced at ≥ cost ÷ 0.15 after measurement.

## 9H. Hard spend controls (per module, per project, per day)

| Control | Default | Enforcement |
|---|---|---|
| Book Engine cap per project | $15 EN / $30 KA | runner checks `spent + estimate ≤ cap` **before** each paid call (reserve → settle); on breach → `PAUSED_BUDGET` |
| Marketing cap per project | $5 | same |
| Audio cap per project | $15 | same; re-render budget separate |
| Film cap per project | trailer $30 · short film $120 | **per-stage ceilings** (keyframes before video); video stage refuses to start without an approved board |
| Whole-project cap | sum of enabled module caps, editable down only by default | admin can raise with a typed confirmation + audit row |
| Daily studio cap / monthly cap | **$50 / $400 (daily owner-approved; both configurable in admin)** | shared across projects; settings row |
| Module kill switch | each module off by default except Book Engine | `StudioSettings.modules.<key>.enabled`; queued jobs of a disabled module are held, not lost |
| Rate/quota guard | Sora/image/TTS concurrency = 1 per resource | backoff + resume; quota errors never double-charge (idempotent cost keys) |
| Retry limits | image 2, clip 2, TTS chunk 3, editor cycle 2 | every attempt is a ledger row |
Caps are checked in code in one place (`costGuard.reserve()`), unit-tested with fake clocks/ledgers, and shown live in the Costs tab.

---

## 10. Implementation phases (A–D) & milestones
Sizing: each milestone = one Azure PR (as in the refactor plan); migrations and production deploys need explicit owner approval.

### Phase A — Dedicated admin + Bible + KDP/Etsy Book Engine (`EN`/`KA`)
Phase A is the only phase with a hard schedule; B–D start only after Phase A's first book is published and the owner approves the next phase.
Add two milestones in front of the engine work: **A0 — Studio shell** (project table, `StudioSettings`, cost ledger + `costGuard`, admin tabs skeleton, module registry,
import-boundary lint rule) and **A1 — Bible** (schema, versioning, editor, `BibleContext` prompt builder, lock/stale logic). Then:

| M | Scope | Exit criteria |
|---|---|---|
| **M0 — Spikes & measurements** (no product code merged) | Typst fixture (§5.2) in EN **and KA** (§9A.5); Georgian blind model test with a native reader + token-cost measurement (§9A.3, §9A.6); KDP previewer upload of the fixture; measure real image + text cost with `RunCost`; confirm KDP/Etsy "(verify)" numbers against official pages; decide poppler vs mupdf for preflight | Written spike report; decision on Typst vs Paged.js; measured cost table replaces §8.1 |
| **M1 — Specs, geometry, preflight core** | `kdpSpecs.ts`, spine/cover calculator, gutter tiers, PDF validator on fixtures, unit tests vs KDP calculator values | Tests green; validator rejects every broken fixture |
| **M2 — Typesetting engine** | Typst runner (subprocess, timeouts, escaping), 2 templates (non-fiction classic, children-picture), interior print + Etsy digital, page-count loop | Fixture book passes preflight and KDP previewer |
| **M3 — Cover** | Wrap cover PDF, spine rules, barcode zone, back cover template | Cover matches KDP calculator, preflight green |
| **M4 — Research + writing pipeline** | Schema + migration (owner approval), `LanguageProfile`, language selector, stage runner, S0–S3 (+ KA native-first pipeline and Georgian Literary Editor pass, §9A), bookMemory, editorial passes, originality gate, admin UI gates | One non-fiction book end-to-end with human gates |
| **M5 — Illustrations** | Visual guide, character sheets, reference-based generation, scene QA, ppi policy | Consistent 14-image book; QA flags work |
| **M6 — Listing kit, mockups, extras** | `listing-kit.json`, mockups, KDP keyword rules, optional EPUB, hardcover cover spec, more templates (fiction, workbook, planner) | Full export bundle for 3 genres |
| **M7 — Controls & optional user offer** | Spend caps UI, daily cap, kill switch, audit log; decide user package/credits (§8.3) | Admin cost dashboard; user offering decided separately |

**Phase A total cap/cost:** ≈ $8.5 EN (≈ $16–20 KA) per non-fiction book; cap $15 / $30 (§9H).

### Phase B — Mockups & Marketing Kit (Module 2, §9D)
| M | Scope | Exit criteria |
|---|---|---|
| B0 | Spike: Three.js + Playwright worker renders a paperback from a real wrap-cover raster; decide worker container vs script | Renders match spine width/trim of the fixture |
| B1 | 3D mockup set (paperback, hardcover, stack, open spread, tablet), deterministic lighting, transparent PNGs | Set generated from any finished book in < 2 min, no AI cost |
| B2 | Etsy 10-image gallery, A+ banners, social set (HTML/Typst templates, brand tokens from Bible) | All sizes validated; text is typeset, never AI-drawn |
| B3 | Lifestyle plate library + compositing, copy blocks, stale-on-new-cover logic, "Send to Digital Market" bridge | Pack regenerates only stale assets |
**Cap:** $5/project (est. $1–2) + one-time plate library ≈ $6.

### Phase C — Audiobook Studio (Module 3, §9E)
| M | Scope | Exit criteria |
|---|---|---|
| C0 | Spike: EN voice A/B (Azure Neural vs HD vs Azure OpenAI TTS); KA blind listening test; verify ACX/retailer rules on synthetic narration | Written provider decision; policy caveat confirmed |
| C1 | Script normaliser, single-narrator render, chunking, room tone, mastering to ACX spec, QC report, chapter MP3 export | QC passes on a 40k-word fixture |
| C2 | Dialogue tagging, multi-voice casting from Bible voice profiles, pronunciation lexicon, M4B with chapters | Two-voice sample approved by admin |
| C3 | KA enablement (only if C0 passes), credits/package decision | KA sample approved by native listener |
**Cap:** $15/project (est. $4–8).

### Phase D — AI Film Studio (Module 4, §9F)
| M | Scope | Exit criteria |
|---|---|---|
| D0 | Spike: identity drift test — 20 keyframes → 20 Sora clips with locked sheets; measure real $/s, quota, drift rate; decide lip-sync stance | Drift/cost report; go/no-go for dialogue shots |
| D1 | Character Reference Sheets (front/3-4/side/back/expressions/wardrobe) + vision QA + lock | Sheets for a 4-character cast pass QA |
| D2 | Screenplay + shot list generator/editor (trailer and episode templates) | Shot list snaps to clip lengths; Bible-only cast |
| D3 | Storyboard keyframes with reference-guided generation, board approval gate | Board approved before any video spend |
| D4 | Image-to-video, voice/music/SFX/subtitle assembly, MP4 export (16:9 + 9:16), resume per shot | 45 s trailer end-to-end under cap |
**Cap:** trailer $30 (est. $12–15), short film $120 (est. $65–75).

Each phase = its own Azure PRs, migrations and deploys need explicit owner approval; modules ship disabled by default (§9H kill switches).

First real publication: human reads the book, runs the external plagiarism check, uploads to KDP manually as a proof copy and
orders a **printed proof** before any public release.

---

## 11. Risks and honest limits
- **Originality can be reduced, not guaranteed.** Layered checks + human approval; no tool can certify "no similarity to any book".
- **Platform policy risk:** KDP/Etsy limits on AI-generated content, disclosure duties, and quality/"mass-produced" enforcement —
  publish few, edited, differentiated books; keep the human gate; re-check policies at each milestone. Account-level risk sits with the owner.
- **Copyright of AI output** is unsettled in many jurisdictions; do not promise buyers exclusive rights.
- **"InDesign quality" is a goal, not a guarantee:** Typst gives good justification and hyphenation, but optical margin alignment,
  manual kerning passes and professional proofing are outside automation; the template tokens + the printed proof close that gap.
- **Georgian literary quality** cannot be certified automatically: the editor pass and deterministic checks cut errors and calques, but a native human read is required; model quality for Georgian must pass the M0 blind test.
- **Transmedia limits:** AI-narrated audiobooks may be refused by Audible/ACX; AI-film identity consistency and lip-sync are not guaranteed; Bible = single canon + QA, not pixel-perfect determinism (§9C.1, §9E.3, §9F.2).
- **Scope/overspend risk:** four modules multiply cost and review load — phases A–D are separate go/no-go decisions, each behind hard caps and kill switches.
- **300 DPI** is true only where native pixels allow (§6.3).
- **Typst and poppler/mupdf are new dependencies** in the backend image (ACR build) — licence review (Typst Apache-2.0; poppler GPL is
  fine as a separate executable but must not be linked; mupdf is AGPL/commercial — prefer poppler binaries or `pdf-lib` + `pdfjs-dist`).
- **Fonts:** only OFL/free-for-embedding faces; keep the license list in `docs`.
- **Data safety:** books are private blobs; admin brief may contain business info — never sent to third-party services except the Azure
  endpoints already in use; no personal data in prompts.

## 12. Decisions needed from the owner
1. Live research (Bing grounding) — yes/no (default no).
2. External plagiarism checker before first publication — yes/no, budget.
3. Typst as the engine (pending M0 spike) — OK to install the binary in the backend image?
4. New tables (§2.1) — approve migration at M4.
5. Admin-only first, with a later fixed-price package (§8.3) rather than per-stage credits?
6. Scope additions beyond the brief: EPUB for Kindle, hardcover case spec (M6).
7. Per-book spend cap default ($15 EN / $30 KA) and daily cap.
8. Who is the native Georgian reader for the M0 blind test and the pre-publication gate? Is Georgian enabled only if a model passes that test?
10. Studio independence: approve a separate `/admin/book-studio` workspace, `Studio*` tables and the import-boundary rule (no reuse of Digital Market agent code).
11. Phase order and go/no-go after Phase A; budget for B0/C0/D0 spikes (≈ $5–10 of real calls).
12. Audiobook: accept that ACX/Audible may not take AI narration (§9E.3); KA voice vendor (Azure-only vs a new vendor).
13. Film: accept no guaranteed lip-sync and statistical face consistency (§9F.2); Sora quota/price confirmation.
14. Spend caps in §9H (module, project, daily/monthly) — daily $50 approved; per-module and monthly values still open to change.
9. Etsy: confirm Georgian listings plus an English listing field are acceptable for the shop; KDP stays EN-only.
