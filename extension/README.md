# CDC Office Tutor — browser extension (Chrome / Edge)

ქართული ქვემოთაა. / Georgian below.

Step-by-step lessons on **Excel, Word and PowerPoint for the web**: an animated hand points at the
real button, everything else dims, a small card explains the step in Georgian or English, and the
lesson moves on by itself when the learner clicks the right thing. Excel practice tasks are checked
automatically, with explanations of typical mistakes. A help chat (corner button + side panel) answers
questions and can "show" the answer with the same hand.

## Try it (no server, no cost)

1. Build once: `cd extension && pnpm install --ignore-workspace && pnpm build`
2. Chrome: open `chrome://extensions` (Edge: `edge://extensions`), switch on **Developer mode**.
3. **Load unpacked** → choose the folder `extension/dist`.
4. Pin the extension (puzzle icon → pin), open <https://excel.cloud.microsoft/> and click the extension icon:
   the side panel opens.
5. **Lesson 0 "Where to start"** → *Start on the page*: the hand shows "Sign in" and "Create blank workbook"
   (works signed out).
6. Signed in, in a blank workbook: **Enter data and AutoSum** → *Start on the page*. After the steps a
   practice card appears; press *Check* (try a wrong range like `=SUM(B1:B4)` to see the explanation).

The help chat uses built-in demo answers until a CDC API address and token are entered in Settings.

## How it is built

| Part | Where |
| --- | --- |
| Lesson format (JSON, not code), types, JSON Schema, validator | `src/lessons/` (`types.ts`, `lesson.schema.json`, `validate.ts`, `data/*.json`) |
| Selector resolver (automation id → aria-label en/ka → role+text → CSS) | `src/engine/resolver.ts` |
| Hand, spotlight, cards in a Shadow DOM root (Office CSS untouched) | `src/engine/overlay.ts`, `card.ts`, `overlayStyles.ts` |
| Lesson player state machine (advance on click / element visible / formula bar) | `src/engine/player.ts` |
| Excel practice: Name Box + formula bar reading, checks, common mistakes, escalating help | `src/practice/`, `src/content/practicePanel.ts` |
| Content script (frame detection, corner chat) | `src/content/` |
| Background worker (routes lessons to the editor frame, chat transport, audio) | `src/background/index.ts` |
| Side panel (React): catalog, search, progress, help chat, settings | `src/sidepanel/` |
| Backend chat endpoint (OFF unless `OFFICE_TUTOR_CHAT_ENABLED=true`) | `Backend/src/routes/officeTutor.ts` |

Adding a lesson: copy a JSON file in `src/lessons/data/`, list it in `src/lessons/index.ts`, run `pnpm test`.

### Selectors: verified vs guessed

- **Verified** on the live page (2026-12-03, signed out): `excel.cloud.microsoft` landing page — "Sign in", "Create blank workbook".
- **Guessed** (from Office's accessible names; not yet checked in a signed-in editor): every ribbon button
  (AutoSum, Bold, Fill Color, Sort & Filter, Insert chart, Word styles / Picture, PowerPoint New Slide / Layout),
  the Name Box and the formula bar. Each target has several fallback strategies; when none matches within 4 s
  the learner sees a centred card with a description and an "I did it" button, so a wrong guess never blocks.
- Georgian aria-labels (`ka`) are guesses for a Georgian Office UI; most learners run Office in English.

### Checks

- `pnpm typecheck`, `pnpm test` (vitest: resolver, schema, checker, mistakes, player, chat/search, CDC connect, catalog sync)
- `pnpm build && PW_FROM=<folder with playwright> pnpm smoke` — loads `dist/` in real Chromium and plays the
  AutoSum lesson on an Excel test double, plus Lesson 0 on the live excel.cloud.microsoft page.

### Privacy and permissions

Content scripts run only on Office web hosts (no sign-in pages). The extension never reads passwords or
file contents; for Excel help it reads the selected cell address, the formula-bar text and a visible error.
The extension may call the production CDC API host only (manifest `host_permissions`); a custom API address
(Settings > Advanced) asks the browser for access to that one address.

### CDC sign-in, knowledge and admin (phase 1b)

- Settings > "Sign in with CDC" opens `www.cdc.org.ge/office-tutor/connect`; the learner presses Connect and the
  page hands an extension-only token (`ot_…`) to `src/connect/index.ts` by same-origin `postMessage`. The token is
  accepted only from that page's top frame and only together with the production API address (`src/shared/cdc.ts`);
  on the server it works for `/api/office-tutor` chat + rating only. Without sign-in the chat stays on offline answers.
- Server answers carry sources (Microsoft Learn links, CC BY 4.0), an optional lesson to open, and thumbs up/down.
- The knowledge base, curated answers, limits and the on/off switch live on the admin page `/admin/office-tutor`
  (Backend `routes/admin/adminOfficeTutor.ts`). After changing lessons run `pnpm sync-lessons` so the backend
  catalog (`Backend/src/config/officeTutorLessons.json`) matches; a test fails when it does not.
Voice plays pre-recorded audio files only (no browser speech synthesis); the button is hidden when a step has none.
Google Docs is prepared behind `FLAGS.googleDocs` (off).

---

# CDC Office დამხმარე — ბრაუზერის გაფართოება (Chrome / Edge)

ნაბიჯ-ნაბიჯ გაკვეთილები **Excel-ის, Word-ისა და PowerPoint-ის ვებვერსიაში**: ანიმაციური ხელი ზუსტად იმ
ღილაკს აჩვენებს, რომელზეც უნდა დააჭირო, დანარჩენი ეკრანი ოდნავ ბნელდება, პატარა ბარათი კი ქართულად ან
ინგლისურად ხსნის ნაბიჯს. სწორ ღილაკზე დაჭერისას გაკვეთილი თავად გადადის შემდეგ ნაბიჯზე. Excel-ის
პრაქტიკული დავალებები ავტომატურად მოწმდება და ტიპურ შეცდომებს გიხსნის. დახმარების ჩატი პასუხობს კითხვებს
და შეუძლია პასუხი იმავე ხელით „გაჩვენოს“.

## როგორ ვცადო (სერვერისა და ხარჯის გარეშე)

1. ერთხელ ააწყე: `cd extension && pnpm install --ignore-workspace && pnpm build`
2. Chrome-ში გახსენი `chrome://extensions` (Edge-ში `edge://extensions`) და ჩართე **Developer mode**.
3. დააჭირე **Load unpacked** და აირჩიე საქაღალდე `extension/dist`.
4. მიამაგრე გაფართოება (თავსატეხის ხატულა → ქინძისთავი), გახსენი <https://excel.cloud.microsoft/> და
   დააჭირე გაფართოების ხატულას — მარჯვნივ გაიხსნება პანელი.
5. **„საიდან დავიწყოთ“** → *დაწყება ეკრანზე*: ხელი გაჩვენებს „Sign in“-ს და „Create blank workbook“-ს
   (ანგარიშში შესვლის გარეშეც მუშაობს).
6. ანგარიშით შესულმა, ცარიელ წიგნში: **„მონაცემები და AutoSum“** → *დაწყება ეკრანზე*. ნაბიჯების მერე
   გამოჩნდება პრაქტიკა; დააჭირე *შემოწმებას* (სცადე არასწორი `=SUM(B1:B4)` — ახსნას ნახავ).

სანამ პარამეტრებში CDC-ის API მისამართი და ტოკენი არ არის ჩაწერილი, ჩატი სადემონსტრაციო პასუხებს იძლევა.

ღილაკების მისამართების (selector) სტატუსი, ტესტები და კონფიდენციალურობა — იხ. ინგლისური ნაწილი ზემოთ.
