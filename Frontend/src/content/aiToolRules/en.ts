import type { ToolRulesLocale } from './types';

const en: ToolRulesLocale = {
  ui: {
    title: 'Rules and how to use',
    accepts: 'What works',
    limits: 'Limits',
    wontWork: 'What will not work',
    showRules: 'What works and what won’t',
    hideRules: 'Hide rules',
    watchVideo: 'Watch video instruction',
    closeVideo: 'Close video',
    trialLine: (days, amount) => (amount ? `Free trial: ${days} days, up to ${amount}` : `Free trial: ${days} days`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Your child’s name, age and a short description of their look and interests', 'One optional photo: JPG, PNG or WebP, up to 8 MB', 'Book language: Georgian or English', 'Book length: 5 to 20 pages'],
      limits: ['Price: 1 ₾ per page, paid after you approve the preview', 'Add-ons: narration +5 ₾, animated video +10 ₾', 'One free revision after the preview'],
      wontWork: ['HEIC, RAW or files over 8 MB — convert the photo to JPG first', 'Group photos or faces hidden by sunglasses, masks or heavy filters', 'Real celebrities or brand and cartoon characters as heroes', 'Other book languages or more than 20 pages'],
    },
    'english-tutor': {
      accepts: ['Your native language and current level (A1–C2)', 'An optional lesson topic, up to 200 characters', 'Chat replies in the dialogue, up to 2,000 characters each'],
      limits: ['A dialogue keeps the last 40 turns', 'Every lesson, answer check and dialogue reply is one AI request'],
      wontWork: ['Learning languages other than English', 'An official certificate — levels here are for practice only', 'Uploading audio files or documents for checking'],
    },
    'smart-reader': {
      accepts: ['Text you paste or type into the reader', '11 languages: English, Georgian, German, Spanish, French, Ukrainian, Turkish, Armenian, Azerbaijani, Russian, Italian', 'Pronunciation check with your microphone in Chrome or Edge'],
      limits: ['Free for everyone, no sign-up needed', 'Up to 30 requests per 10 minutes and 200 per day from one device', 'Text up to 6,000 characters, phrases up to 200'],
      wontWork: ['Files, PDFs, e-books or web links — paste the text itself', 'DRM-protected e-books or copy-protected pages', 'Pronunciation check in browsers without speech recognition (Firefox, some iPhone browsers)'],
    },
    'educator-hub': {
      accepts: ['Test source: JPG, PNG, WebP or PDF up to 15 MB, or pasted text up to 12,000 characters', 'Homework photo: JPG, PNG or WebP up to 10 MB, or text up to 20,000 characters', 'Up to 30 questions per test, lessons of 5–180 minutes', 'Output in Georgian or English'],
      limits: ['Paid plan: up to 300 generations and 50 homework checks a month', '20 generations per 10 minutes'],
      wontWork: ['Word, PowerPoint or HEIC files — save as PDF or JPG first', 'Handwriting that is unreadable in the photo', 'Final grades without your review — AI grading is a draft for the teacher'],
    },
    'ai-agents': {
      accepts: ['A task description from 3 to 2,000 characters', 'Three agents: content writer, analytics, business assistant', 'Answers in Georgian or English'],
      limits: ['20 requests per 5 minutes'],
      wontWork: ['Uploading files or spreadsheets — paste the numbers into the task', 'Live internet or market data — the agents do not browse the web', 'Legal or financial decisions without a specialist’s review'],
    },
    'cnc-dxf': {
      accepts: ['A JPG, PNG or WebP photo up to 8 MB', 'Width 20–600 mm; the height follows the photo', 'Wood / plywood stencil, or leather / acrylic engrave + cut'],
      limits: ['Free demo: one watermarked preview, no file', 'Standard file 1 credit, AI portrait 5 credits', '16 credits a day with the 29 ₾ pass; top-ups 5 / 10 / 15 ₾'],
      wontWork: ['Group photos, sunglasses or heavy filters: the face contours get noisy', 'Very dark or blurred pictures', 'Shading and colour: the result is black-and-white line work', 'Machines that cannot read DXF: use the SVG file instead'],
    },
    'chatbot-builder': {
      accepts: ['Knowledge files: PDF, DOCX, MD or TXT, up to 20 MB each', 'Question-and-answer entries and an instruction prompt of 10–4,000 characters', 'Up to 20 website domains where the chat may appear'],
      limits: ['1 active chatbot per account', 'Up to 2,000 replies a month', 'Each visitor can send 30 messages per 5 minutes'],
      wontWork: ['Scanned image-only PDFs without selectable text', 'Excel or PowerPoint files', 'Reading your website automatically — add its content as files or Q&A', 'Websites that are not in your allowed domains list'],
    },
    'media-studio': {
      accepts: ['Audio or video files: MP4, MOV, WEBM, MP3, WAV, M4A up to 300 MB', 'Public YouTube links (youtube.com/watch, /shorts, youtu.be)', 'Translation text up to 2,000 characters; voice-over text up to 8,000 characters'],
      limits: ['Every transcription, translation or voice-over is one generation'],
      wontWork: ['Private, members-only or age-restricted YouTube videos', 'Links from other sites (Facebook, Instagram, TikTok, Google Drive) — download and upload the file', 'DRM-protected streams such as Netflix or paid courses'],
    },
    'design-studio': {
      accepts: ['Images from your computer, edited right in the browser', 'Vector drawing with export of your work', 'Mentor questions up to 2,000 characters, in 9 languages'],
      limits: ['Every AI mentor answer is one request', 'Your files stay in your browser — save your work before closing the tab'],
      wontWork: ['Asking the mentor to edit the image for you — it explains, you edit', 'Very large print files may be slow in the browser', 'Fonts that are not installed on your computer'],
    },
    'code-studio': {
      accepts: ['HTML, CSS and JavaScript with live preview', 'SQL on sample tables students, courses and orders: SELECT with WHERE, ORDER BY and LIMIT, and INSERT'],
      limits: ['Everything runs in your browser; nothing is saved on the server'],
      wontWork: ['JOIN, CREATE TABLE or connecting to a real database', 'Server-side code (Node.js, PHP, Python) or npm packages', 'Calls to external APIs blocked by the browser'],
    },
    proctoring: {
      accepts: ['Exam topic (3–500 characters) and 1–50 multiple-choice questions', 'Source material: PDF, DOCX, MD or TXT up to 20 MB; page photos up to 15 MB', 'Video or audio up to 300 MB, or a public YouTube link'],
      limits: ['Each new exam or retest counts as one exam', 'Candidates need a computer with a camera, microphone and a modern browser'],
      wontWork: ['Private or age-restricted YouTube videos', 'Scanned PDFs without selectable text — upload page photos instead', 'Candidates who block camera access — the session is flagged'],
    },
    'coloring-pages': {
      accepts: ['A topic of 2–200 characters, in any language', 'Printable black-and-white A4 pages'],
      limits: ['1 free page, then credit packs; credits never expire', 'Up to 20 pages per hour, one drawing at a time'],
      wontWork: ['18+ content, hate, violence, weapons or drugs', 'Real people or brand and cartoon characters', 'Coloured pictures — the tool draws line art only'],
    },
    'trainer-live-training': {
      accepts: ["Title 3–200 characters, description 20–2,000 characters", "Cover image: JPG, PNG or WebP, up to 10 MB", "Meeting link (Zoom, Google Meet, Teams), https only", "Promo video as a link: YouTube, Vimeo or .mp4", "Seats from 1 to 10,000, price in GEL (0 = free)"],
      limits: ["Appears on the site only after an admin approves it", "After approval you can change only the date, time, schedule, link and seats", "An AI mentor is added automatically and answers each student in their site language"],
      wontWork: ["Uploading a video file as the promo — paste a YouTube or Vimeo link", "Private or expiring meeting links students cannot open", "Changing the title, description or price after approval — contact an admin"],
    },
    'trainer-course-video': {
      accepts: ["Lesson video: MP4 (H.264) recommended, MOV and WebM also work", "Up to 2 GB per video", "Cover and banner image: JPG, PNG or WebP, up to 10 MB"],
      limits: ["The course appears on the site after an admin reviews and approves it", "Every course gets an AI assistant that helps students in their own language", "Large videos take a few minutes to upload and process"],
      wontWork: ["Files over 2 GB — split them into several lessons", "DRM-protected videos or videos you do not own the rights to", "A private YouTube link as the lesson video"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, text and code files, ZIP, images (PNG, JPG, WEBP)", "Typed answers up to 20,000 characters", "Photos and screenshots of your work — the mentor looks at them directly"],
      limits: ["One file per answer, up to 20 MB", "Scanned PDFs are read with OCR and may take longer", "ZIP: only the text, code, Office and PDF files inside are read, up to 30 files", "The mentor reads up to about 16,000 characters of an attached file"],
      wontWork: ["Password-protected or DRM-protected files cannot be read", "Video and audio files", "Images inside a ZIP — upload the image on its own instead", "node_modules, .git and build folders inside a ZIP — they are skipped"],
    },
    'trainer-final-exam': {
      accepts: ["Exam title 3–200 characters, topic 3–500 characters", "Optional material: pasted notes or lesson text, up to 120,000 characters", "1–50 multiple choice questions, time limit 5–180 minutes"],
      limits: ["Up to 10 exams per training", "Students see the exam on their live trainings page while it is open; results are matched to them by the email they type", "Generating takes about a minute"],
      wontWork: ["Deleting an exam someone already took: close it instead", "Uploading a file here: paste the text instead", "Editing questions after generating: create a new exam"],
    },
    'trainer-live-classroom': {
      accepts: ["Screen sharing in desktop Chrome, Edge or Firefox", "Chat messages up to 1,000 characters", "Session recording (trainer): WebM, up to 100 MB"],
      limits: ["Shared screens refresh every 3 seconds; this is not a live video stream", "Attendance counts only while this page stays open", "The call link opens for students 2 hours before the start"],
      wontWork: ["Screen sharing on most phones and tablets", "Recordings longer than about 1 hour (over 100 MB)", "Sending files in the chat: share a link instead"],
    },
  },
};

export default en;
