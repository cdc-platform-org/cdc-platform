# Book Studio — Phase A0 report (studio shell + Typst/KDP spike)

Date: 2026-12-15 · Branch `feat/book-studio-a0` · Plan: [AI_BOOK_AUTHOR_AGENT.md](AI_BOOK_AUTHOR_AGENT.md) (§9B, §5.2, §7)
Status: built and verified locally. **Contains a migration** (4 new `studio_*` tables, purely additive). Not deployed; no Azure change.

## 1. What A0 delivers

| Area | Where |
|---|---|
| Isolated admin API `/api/admin/book-studio` (overview, settings, projects, costs ledger, KDP calculator) | `Backend/src/routes/admin/bookStudio/`, `Backend/src/schemas/bookStudio.ts` |
| `Studio*` tables: `StudioProject`, `StudioSettings`, `StudioCostEvent`, `StudioAuditLog` | `Backend/prisma/schema.prisma`, migration `20261215100000_book_studio_a0` |
| Module registry (4 modules, only Book Engine on) + settings (daily $50, monthly $400, EN $15 / KA $30 project caps, ka-GE TTS on Azure) | `services/bookStudio/modules.ts`, `settings.ts` |
| **`costGuard.reserve()`**: module switch → project cap → module cap → daily cap → monthly cap, idempotent keys, serialised by a Postgres advisory lock, stale-reservation sweep | `services/bookStudio/cost/` |
| Isolation boundary: ESLint `no-restricted-imports` both directions + a jest test that lints a violating snippet and scans every file | `Backend/eslint.config.mjs`, `services/bookStudio/__tests__/isolationBoundary.test.ts` |
| KDP geometry (trims, bleed, gutter tiers, spine, wrap, barcode zone, page-count/gutter stabiliser) | `services/bookStudio/kdp/kdpSpecs.ts` |
| PDF inspector + preflight rules (page size/count, even count, fonts embedded, effective ppi, cover size from final page count) | `services/bookStudio/preflight/` |
| Admin console `/admin/book-studio`: language selector (EN/KA, KDP-unsupported banner for KA), projects, caps, KDP calculator, placeholders for later phases | `Frontend/pages/admin/book-studio/`, `Frontend/src/components/bookStudio/`, `Frontend/src/services/bookStudioService.ts` |
| Typst templates + spike runner | `Backend/assets/book-studio/typst/{interior,cover}.typ`, `Backend/scripts/bookStudioSpike.ts` |

`costGuard` is wired and tested but no paid call exists yet (A0 has no AI calls). Every future module must call it; the rule is in the plan (§9H).

## 2. Spike result: Typst 0.15.1 builds KDP-shaped PDFs — 43/43 checks

Run (Typst is an external binary, not in the repo or image):
```
TYPST_BIN=<typst.exe> SPIKE_OUT=<dir> npx ts-node --transpile-only scripts/bookStudioSpike.ts
```
Fixture: 6×9 in, with bleed, EN and KA, built through the real page-count ↔ gutter loop; wrap covers at 24/30/60/100/120/178/200 pages and three paper types.

| Check | Result |
|---|---|
| Interior page = trim + 0.125 in outside/top/bottom (6.125 × 9.25), every page the same | pass (EN 24 pp, KA 30 pp, long book 178 pp) |
| Gutter tier follows the final page count | 178-page book: 0.375 → 0.5 in in 2 iterations; short books stay 0.375 |
| Even page count, ≥ 24 pages (blank padding) | pass |
| Fonts embedded (subset) — Literata, Noto Serif Georgian, FiraGO; `--ignore-system-fonts`, no Typst warnings | pass |
| Full-bleed image effective resolution | 300 ppi (1838×2775 px over 6.125×9.25 in) |
| Georgian + Latin text copy/paste round-trip (`ToUnicode`) | pass (text extracted equals the source string) |
| TrimBox/BleedBox | Typst writes only MediaBox → added by pdf-lib post-step |
| Reproducible build | byte-identical on rebuild (needs `SOURCE_DATE_EPOCH` and pdf-lib `updateMetadata:false`) |
| Wrap cover size = calculator (white/cream/premiumColor), 1 page | pass; e.g. 6×9, 200 pp white → 12.7004 × 9.25 in, spine 0.4504 in |
| Spine text only from 79 pages | absent at 24/30/60 pp, present at 100/120/178/200 pp (checked by text extraction) |
| Barcode zone 2 × 1.2 in, bottom-right of back cover | drawn at the calculated place as a plain white box (visual check) |
| Speed | ≈ 0.3 s per 30-page interior |

### Findings that change the plan
1. **Visual check caught a real layout bug** the automated checks missed: `par(spacing: 0pt)` makes one paragraph's last line collide with the next (Typst uses `spacing`, not `leading`, between paragraphs and text boxes end at the baseline). Fixed: `spacing = leading`. → every template gets a rendered-PNG review in M2; preflight alone is not enough.
2. **Typst has no PDF/X and no TrimBox/BleedBox**; the latter is post-processed. KDP does not need PDF/X.
3. **`@fontsource` files are Unicode-range subsets** (Noto Serif Georgian "georgian" file has only Georgian). A font stack `("Literata", "Noto Serif Georgian")` falls back per glyph correctly, but M2 should ship the **full** OFL TTFs (Noto Serif Georgian, FiraGO, a Latin book serif) in `Backend/assets/fonts/` instead of converting subsets at build time.
4. Georgian has no italic; emphasis in KA templates must use weight/tracking (the Literata italic is Latin-only).
5. Typst needs the **fonts as TTF/OTF**; `woffToSfnt.ts` converts fontsource WOFF losslessly (used by the spike).

## 3. Not verified yet (honest list)
- **KDP's own previewer/calculator**: the fixture was not uploaded (needs the owner's KDP account); the numbers are the plan's "(verify)" values. Compare against KDP's cover calculator before M3.
- **Printed proof**, CMYK conversion/colour shift, real-paper spine fit.
- Margin measurement from rendered pixels, "barcode zone is empty" and safe-zone validators (need raster analysis — M2/M3).
- Georgian **hyphenation** (KA templates run unhyphenated and justified; looked fine at 6×9/10.5 pt, untested on 5.5×8.5 or narrow columns) and a rule-based syllabifier.
- Widow/orphan costs are set but their visual effect was not measured; the drop cap is a simple 2-line approximation; folios still print on blank versos (suppress in M2).
- Typst in the Docker image (static binary, Apache-2.0; ~22 MB zip) and running it as an untrusted-input subprocess (all text is passed as JSON data, never as Typst code — keep it that way).
- No AI calls, no storage, no Bible/Manuscript tables yet (Phase A1+).

## 4. Review findings fixed before merge
Two read-only reviewers (security, correctness) ran on the first commit. Fixed here, each with a test that fails without the fix:
- **costGuard**: a throw after a possibly-billed call is now billed at the estimate (only `NotChargedError` releases), so a timeout cannot dodge the daily cap; `release()` can no longer turn SETTLED spend into RELEASED; crash recovery now *settles* stale reservations at their estimate (`settleStale`) instead of forgetting them.
- **Limits loader**: Georgian projects get the scaled Book Engine cap (KA $30 vs EN $15); a module must be selected on the project *and* on globally; the default project cap = language cap + caps of the other selected modules.
- **KDP tables**: 701–828 pages need a 0.875 in gutter (was 0.75); cream paper tops out at 776 pages. The plan §7.1 was corrected too.
- **PDF inspector**: CTM multiplication order (rotated non-square images swapped axes), string/inline-image bytes no longer read as operators, images and fonts inside Form XObjects are found, one unembedded font dict taints a shared BaseFont.
- **Security**: only SUPER_ADMIN may set a custom project spend cap; TTS provider is an allow-list; the spike script refuses to wipe a non-empty directory it did not create; the cost lock uses the two-key advisory form.
- Known and left for later: the audit row of a settings change is written right after the update rather than in the same transaction (low).

## 5. How it was verified
`tsc --noEmit` (Backend + Frontend) clean; Backend jest `bookStudio` suites (kdp 20, costGuard 18, isolation 5, preflight 10) and `routes/admin/bookStudio` (10, against a private Postgres with the full migration chain applied from scratch); ESLint clean on all new files (one test-file `any` warning). The spike script is a manual tool, not part of CI.
