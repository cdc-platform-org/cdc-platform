import { useState, useEffect, useCallback, useRef, FormEvent, ChangeEvent } from 'react';
import { ClipboardList, Plus, Trash2, Copy, Check, Lock, Unlock, Users, UploadCloud, Download, RefreshCw, ShieldAlert, FileText, Type, Video, Link2, Image as ImageIcon, BarChart3, ListChecks, Shuffle } from 'lucide-react';
import {
  getMyExamSessions,
  createExamSession,
  getExamSession,
  updateExamSessionStatus,
  updateExamSessionShowResults,
  deleteExamSession,
  parseExamSourceFile,
  parseExamSourceVideoFile,
  parseExamSourceYoutube,
  parseExamSourceImage,
  downloadExamReport,
  generateAdaptiveRetest,
  ExamSessionSummary,
  ExamSessionDetail,
  ExamSubmissionRow,
  ExamQuestionWithAnswer,
} from '../../services/examProctoringService';
import { SupportedLocale } from '../../utils/locale';
import EvidenceGallery from '../exam/evidence/EvidenceGallery';

type SourceMode = 'file' | 'text' | 'video' | 'image';
type VideoSourceMode = 'youtube' | 'upload';

type SetupGuidePlatform = 'wordpress' | 'shopify' | 'html';
type QuestionPreset = 'quick' | 'standard' | 'deep';

const PRESET_COUNTS: Record<QuestionPreset, number> = { quick: 5, standard: 15, deep: 25 };

const dictBase = {
  ka: {
    title: 'AI გამოცდის პროქტორინგი',
    subtitle: 'მიეცით ტექსტი, PDF, ფოტო ან ვიდეო — AI შეადგენს კითხვებს. თითოეულ მოსწავლესთან კითხვები და პასუხები სხვადასხვა რიგითაა არეული.',
    newExam: '+ ახალი გამოცდა',
    noExams: 'ჯერ არცერთი გამოცდა არ შეგიქმნიათ.',
    createFirst: 'შექმენით პირველი გამოცდა',
    examTitle: 'გამოცდის სახელი',
    topic: 'თემა / საგანი',
    topicPlaceholder: 'მაგ: Python — ცვლადები და მონაცემთა ტიპები',
    description: 'აღწერა (არასავალდებულო)',
    sourceUpload: 'სასწავლო მასალა (რეკომენდებული)',
    sourceUploadHint: 'თუ მასალას მიუთითებთ, AI კითხვებს მხოლოდ ამ მასალიდან შეადგენს, მასალის ენაზე.',
    uploadFile: 'ფაილის ატვირთვა',
    uploadingFile: 'მუშავდება…',
    sourceAttached: 'მასალა მიბმულია ✓',
    sourceModeFile: 'ფაილი',
    sourceModeText: 'ტექსტი',
    sourceModeVideo: 'ვიდეო',
    sourceModeImage: 'სურათი',
    sourceTextPlaceholder: 'ჩასვით წყარო ტექსტი აქ — ვაკანსიის აღწერა, სასწავლო მასალა და ა.შ.',
    sourceVideoYoutubeTab: 'YouTube ბმული',
    sourceVideoUploadTab: 'ფაილის ატვირთვა',
    sourceVideoYoutubePlaceholder: 'https://www.youtube.com/watch?v=...',
    sourceVideoTranscribeButton: 'ტრანსკრიფციის გენერაცია',
    sourceVideoTranscribing: 'მუშავდება… (შეიძლება რამდენიმე წუთი დასჭირდეს)',
    sourceImageUploadCta: 'ფოტოების ატვირთვა',
    sourceImageHint: 'ერთი ან რამდენიმე ფოტო სახელმძღვანელოდან, სლაიდი ან სამუშაო ფურცელი — AI ამოიკითხავს ტექსტს.',
    sourceImageProcessing: 'სურათის ანალიზი…',
    presetTitle: 'კითხვების რაოდენობა',
    presetQuick: 'სწრაფი ტესტი (5)',
    presetStandard: 'სტანდარტული (15)',
    presetDeep: 'ღრმა შეფასება (25)',
    mcqCount: 'ტესტის კითხვების რაოდენობა (1-50)',
    duration: 'ხანგრძლივობა (წუთი)',
    includeCode: 'დაამატე პროგრამირების კითხვა',
    includePractical: 'დაამატე 1 ღია კითხვა (მოსწავლე წერს პასუხს, AI აფასებს)',
    showResults: 'დასრულებისთანავე აჩვენე მოსწავლეს ქულა და პასუხები ახსნებით, და გაუგზავნე მეილზე',
    showResultsHint: 'გამორთე, თუ იგივე გამოცდა სხვა ჯგუფსაც აქვს ჩასაბარებელი და არ გინდა, რომ სწორი პასუხები გავრცელდეს.',
    explanationLabel: 'ახსნა მოსწავლისთვის',
    summaryTitle: 'გამოცდის შეჯამება',
    summaryUntitled: 'უსახელო გამოცდა',
    summaryQuestions: 'კითხვები',
    summaryDuration: 'ხანგრძლივობა',
    summaryMinutes: 'წთ',
    summaryPerQuestion: 'დრო ერთ კითხვაზე',
    summarySeconds: 'წამი',
    summaryMaterial: 'სასწავლო მასალა',
    summaryMaterialNone: 'არ არის — მხოლოდ თემიდან',
    summaryMaterialWords: (n: number) => `მიბმულია (${n} სიტყვა)`,
    summaryShuffle: 'არევა თითოეულ მოსწავლესთან',
    howTitle: 'როგორ მუშაობს',
    howStep1: 'AI შეადგენს კითხვებს მასალიდან. „კითხვები“ ჩანართში გადახედეთ მათ და სწორ პასუხებს.',
    howStep2: 'გაუზიარეთ ერთი „მოსწავლის ბმული“ მთელ კლასს.',
    howStep3: 'მოსწავლე რთავს კამერას და მიკროფონს, კითხვებს არეული რიგით ხედავს. 3 ტაბის გადართვა ან ჩასმა გამოცდას ასრულებს.',
    howStep4: '„შედეგები & ანალიტიკა“-ში ნახავთ ქულებს, ყველაზე რთულ კითხვებს და ჩამოტვირთავთ Excel-ს.',
    shuffleNote: 'თითოეულ მოსწავლეს კითხვების რიგი და პასუხების (A-D) რიგი ავტომატურად ერევა — მეზობლები ვერ გადაიწერენ.',
    tabQuestions: 'კითხვები',
    questionsTitle: 'გამოცდის კითხვები და სწორი პასუხები',
    questionsHint: 'გადახედეთ კითხვებს მოსწავლეებისთვის გაგზავნამდე. მოსწავლეები ამ კითხვებს არეული რიგით ნახავენ.',
    rubric: 'შეფასების კრიტერიუმი',
    classSummary: 'კლასის შედეგები',
    finishedCount: 'დაასრულა',
    avgScore: 'საშუალო ქულა',
    highLow: 'მაქს. / მინ.',
    flaggedCount: 'დარღვევით',
    questionStats: 'კითხვების ანალიზი (ყველაზე რთული ზემოთ)',
    correctPct: 'სწორად უპასუხა',
    exportCsv: 'შედეგების ჩამოტვირთვა (Excel/CSV)',
    csvName: 'სახელი',
    csvEmail: 'ელ. ფოსტა',
    csvStarted: 'დაწყება',
    create: 'გამოცდის გენერირება',
    creating: 'AI აგენერირებს კითხვებს…',
    cancel: 'გაუქმება',
    active: 'აქტიური',
    closed: 'დახურული',
    close: 'დახურვა',
    reopen: 'ხელახლა გახსნა',
    delete: 'წაშლა',
    deleteConfirm: 'დარწმუნებული ხართ, რომ გსურთ ამ გამოცდის წაშლა?',
    tabCandidate: 'მოსწავლის ბმული',
    tabEmbed: 'ჩაშენება',
    tabResults: 'შედეგები & ანალიტიკა',
    candidateLinkTitle: 'მოსწავლის ბმული',
    candidateLinkHint: 'გაუზიარეთ ეს ერთი ბმული ყველა მოსწავლეს — თითოეული შეიყვანს სახელს და ელ. ფოსტას.',
    embedTitle: 'ჩაშენების კოდი',
    embedHint: 'ჩასვით ეს კოდი თქვენი კარიერის გვერდზე — გამოჩნდება "შეფასების გავლა" ღილაკი.',
    setupGuideTitle: 'დაყენებისა და ინტეგრაციის სახელმძღვანელო',
    setupWordpress: 'WordPress',
    setupShopify: 'Shopify',
    setupHtml: 'Custom HTML',
    setupWordpressSteps: [
      'WordPress ადმინ პანელში გადადით Appearance → Theme File Editor-ში.',
      'გახსენით footer.php და ჩასვით კოდი </body> ტეგის წინ.',
      'ან გამოიყენეთ "Insert Headers and Footers" ტიპის plugin.',
    ],
    setupShopifySteps: [
      'Shopify ადმინში გადადით Online Store → Themes → Edit Code-ზე.',
      'გახსენით theme.liquid ფაილი Layout საქაღალდეში.',
      'ჩასვით კოდი </body> ტეგის წინ და შეინახეთ.',
    ],
    setupHtmlSteps: [
      'გახსენით თქვენი საიტის HTML ფაილი ან CMS-ის template რედაქტორი.',
      'იპოვეთ დახურვის </body> ტეგი გვერდის ბოლოში.',
      'ჩასვით კოდი პირდაპირ </body> ტეგის წინ.',
    ],
    copy: 'კოპირება',
    copied: 'დაკოპირდა ✓',
    submissionsTitle: 'მოსწავლეების შედეგები',
    noSubmissions: 'ჯერ არცერთ მოსწავლეს არ ჩაუბარებია.',
    mcqScore: 'ტესტი',
    practicalScore: 'პრაქტიკული',
    totalScore: 'ჯამური',
    integrityScore: 'მთლიანობის ქულა',
    tabSwitches: 'ტაბის გადართვა',
    copyPasteCount: 'კოპირება/ჩასმა',
    cameraAudioViolations: 'კამერა/მიკროფონის დარღვევა',
    aiTextScore: 'AI-ტექსტის ალბათობა',
    status: 'სტატუსი',
    inProgress: 'მიმდინარეობს',
    completed: 'დასრულებული',
    flagged: 'მონიშნული (დარღვევა)',
    aiFeedback: 'AI შეფასება',
    downloadReport: 'PDF ანგარიშის ჩამოტვირთვა',
    downloading: 'იტვირთება…',
    reportLanguageQuestion: 'რა ენაზე ჩამოვტვირთო ანგარიში?',
    reportLangKa: 'ქართულად',
    reportLangEn: 'ინგლისურად',
    generateRetest: 'ადაპტური Retest-ის გენერირება',
    generatingRetest: 'გენერირდება…',
    retestGenerated: 'Retest შექმნილია — იხილეთ ახალი გამოცდა სიაში.',
    studyGuideTitle: 'ადაპტური სასწავლო გზამკვლევი',
    weakTopics: 'გასაუმჯობესებელი თემები',
    noStudyGuide: 'ამ კანდიდატისთვის ჯერ არ არის გენერირებული სასწავლო გზამკვლევი (ქულა საკმარისად მაღალი იყო ან ჯერ არ დასრულებულა).',
    genericError: 'დაფიქსირდა შეცდომა. სცადეთ თავიდან.',
  },
  en: {
    title: 'AI Exam Proctoring',
    subtitle: 'Give it text, a PDF, photos or a video — AI writes the questions. Every student gets the questions and answers in a different shuffled order.',
    newExam: '+ New Exam',
    noExams: "You haven't created any exams yet.",
    createFirst: 'Create your first exam',
    examTitle: 'Exam Title',
    topic: 'Topic / Role',
    topicPlaceholder: 'e.g. Python — variables and data types',
    description: 'Description (optional)',
    sourceUpload: 'Study Material (recommended)',
    sourceUploadHint: 'When you add material, AI writes the questions only from it, in the material\'s language.',
    uploadFile: 'Upload File',
    uploadingFile: 'Processing…',
    sourceAttached: 'Material attached ✓',
    sourceModeFile: 'File',
    sourceModeText: 'Text',
    sourceModeVideo: 'Video',
    sourceModeImage: 'Image',
    sourceTextPlaceholder: 'Paste source text here — a job description, study material, etc.',
    sourceVideoYoutubeTab: 'YouTube Link',
    sourceVideoUploadTab: 'Upload File',
    sourceVideoYoutubePlaceholder: 'https://www.youtube.com/watch?v=...',
    sourceVideoTranscribeButton: 'Generate Transcript',
    sourceVideoTranscribing: 'Processing… (this can take a few minutes)',
    sourceImageUploadCta: 'Upload Photos',
    sourceImageHint: 'One or more textbook photos, slides, or worksheets — AI will read the text.',
    sourceImageProcessing: 'Analyzing image…',
    presetTitle: 'Question Count',
    presetQuick: 'Quick Quiz (5)',
    presetStandard: 'Standard (15)',
    presetDeep: 'Deep Assessment (25)',
    mcqCount: 'Multiple-choice question count (1-50)',
    duration: 'Duration (minutes)',
    includeCode: 'Add a coding question',
    includePractical: 'Add 1 open-ended question (written answer, graded by AI)',
    showResults: 'Show students their score and answers with explanations right after they finish, and email them',
    showResultsHint: 'Turn this off if another group still has to sit the same exam and you don\'t want the correct answers to spread.',
    explanationLabel: 'Explanation for students',
    summaryTitle: 'Exam summary',
    summaryUntitled: 'Untitled exam',
    summaryQuestions: 'Questions',
    summaryDuration: 'Duration',
    summaryMinutes: 'min',
    summaryPerQuestion: 'Time per question',
    summarySeconds: 'sec',
    summaryMaterial: 'Study material',
    summaryMaterialNone: 'None — topic only',
    summaryMaterialWords: (n: number) => `Attached (${n} words)`,
    summaryShuffle: 'Shuffled per student',
    howTitle: 'How it works',
    howStep1: 'AI writes the questions from your material. Review them and the answer key in the Questions tab.',
    howStep2: 'Share one student link with the whole class.',
    howStep3: 'Students turn on camera and mic and see questions in a shuffled order. 3 tab switches or pastes end the exam.',
    howStep4: 'Results & Analytics shows scores, the hardest questions, and an Excel download.',
    shuffleNote: 'Each student automatically gets a different question order and A-D answer order, so neighbours can\'t copy.',
    tabQuestions: 'Questions',
    questionsTitle: 'Exam questions & answer key',
    questionsHint: 'Review the questions before sharing the link. Students see them in a shuffled order.',
    rubric: 'Grading rubric',
    classSummary: 'Class summary',
    finishedCount: 'Finished',
    avgScore: 'Average score',
    highLow: 'High / Low',
    flaggedCount: 'Flagged',
    questionStats: 'Question analysis (hardest first)',
    correctPct: 'Answered correctly',
    exportCsv: 'Download results (Excel/CSV)',
    csvName: 'Name',
    csvEmail: 'Email',
    csvStarted: 'Started',
    create: 'Generate Exam',
    creating: 'AI is generating questions…',
    cancel: 'Cancel',
    active: 'Active',
    closed: 'Closed',
    close: 'Close',
    reopen: 'Reopen',
    delete: 'Delete',
    deleteConfirm: 'Are you sure you want to delete this exam?',
    tabCandidate: 'Candidate Link',
    tabEmbed: 'Embed & Share',
    tabResults: 'Results & Analytics',
    candidateLinkTitle: 'Candidate Link',
    candidateLinkHint: 'Share this link with candidates directly.',
    embedTitle: 'Embed Script',
    embedHint: 'Paste this on your careers page — renders a "Take Assessment" button.',
    setupGuideTitle: 'Setup & Integration Guide',
    setupWordpress: 'WordPress',
    setupShopify: 'Shopify',
    setupHtml: 'Custom HTML',
    setupWordpressSteps: [
      'In your WordPress admin, go to Appearance → Theme File Editor.',
      'Open footer.php and paste the snippet right before the closing </body> tag.',
      'Or use a plugin like "Insert Headers and Footers".',
    ],
    setupShopifySteps: [
      'In your Shopify admin, go to Online Store → Themes → Edit Code.',
      'Open theme.liquid inside the Layout folder.',
      'Paste the snippet right before the closing </body> tag and save.',
    ],
    setupHtmlSteps: [
      "Open your site's HTML file or your CMS's template editor.",
      'Find the closing </body> tag near the bottom of the page.',
      'Paste the snippet directly before </body>.',
    ],
    copy: 'Copy',
    copied: 'Copied ✓',
    submissionsTitle: 'Candidate Reports',
    noSubmissions: 'No candidates have taken this exam yet.',
    mcqScore: 'MCQ',
    practicalScore: 'Practical',
    totalScore: 'Total',
    integrityScore: 'Integrity Score',
    tabSwitches: 'Tab Switches',
    copyPasteCount: 'Copy/Paste',
    cameraAudioViolations: 'Camera/Mic Violations',
    aiTextScore: 'AI-Written Likelihood',
    status: 'Status',
    inProgress: 'In Progress',
    completed: 'Completed',
    flagged: 'Flagged (violation)',
    aiFeedback: 'AI Feedback',
    downloadReport: 'Download PDF Report',
    downloading: 'Downloading…',
    reportLanguageQuestion: 'Which language should the report be in?',
    reportLangKa: 'Georgian',
    reportLangEn: 'English',
    generateRetest: 'Generate Adaptive Retest',
    generatingRetest: 'Generating…',
    retestGenerated: 'Retest created — see the new exam in the list.',
    studyGuideTitle: 'Adaptive Study Guide',
    weakTopics: 'Areas to Improve',
    noStudyGuide: "No study guide generated for this candidate yet (score was high enough, or the attempt isn't complete).",
    genericError: 'Something went wrong. Please try again.',
  },
};

// English fallback for locales without a translation yet.
const dict: Record<SupportedLocale, typeof dictBase.en> = {
  ...dictBase,
  de: dictBase.en,
  es: dictBase.en,
  fr: dictBase.en,
  uk: dictBase.en,
};

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  CLOSED: 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/30',
};
const SUBMISSION_BADGE: Record<string, string> = {
  IN_PROGRESS: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30',
  COMPLETED: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  FLAGGED: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30',
};

const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500';
const labelClass = 'block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1.5';

const emptyForm = { title: '', topic: '', description: '', mcqCount: 15, durationMinutes: 30, includeCodeQuestion: false, includePracticalQuestion: false, showResultsToCandidate: true, rawContent: '' };

function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-300"
    >
      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
      {copied ? copiedLabel : label}
    </button>
  );
}

type Dict = typeof dict[SupportedLocale];

function QuestionsPanel({ questions, t }: { questions: ExamQuestionWithAnswer[]; t: Dict }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 p-6">
      <h3 className="text-sm font-black tracking-wide flex items-center gap-1.5 mb-1">
        <ListChecks className="w-4 h-4 text-slate-400" />
        {t.questionsTitle} ({questions.length})
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">{t.questionsHint}</p>
      <ol className="space-y-4">
        {questions.map((q, i) => (
          <li key={q.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-sm font-bold text-slate-900 dark:text-white mb-2">
              {i + 1}. {q.question}
            </p>
            {q.type === 'MCQ' && q.options ? (
              <ul className="space-y-1">
                {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                  const correct = q.correctAnswer === letter;
                  return (
                    <li
                      key={letter}
                      className={`text-xs rounded-md px-2 py-1 ${
                        correct ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {letter}. {q.options![letter]} {correct && '✓'}
                    </li>
                  );
                })}
              </ul>
            ) : (
              q.correctAnswer && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold">{t.rubric}:</span> {q.correctAnswer}
                </p>
              )
            )}
            {q.explanation && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-bold">{t.explanationLabel}:</span> {q.explanation}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function ClassAnalytics({ detail, t }: { detail: ExamSessionDetail; t: Dict }) {
  const finished = detail.submissions.filter((s) => s.status !== 'IN_PROGRESS');
  const scores = finished.map((s) => s.totalScore ?? s.mcqScore).filter((v): v is number => v != null);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const high = scores.length ? Math.max(...scores) : null;
  const low = scores.length ? Math.min(...scores) : null;
  const flagged = finished.filter((s) => s.status === 'FLAGGED').length;

  const mcqQuestions = detail.questions.filter((q) => q.type === 'MCQ');
  const questionStats = mcqQuestions
    .map((q, index) => {
      const answered = finished.filter((s) => s.answers && s.answers[q.id]);
      const correct = answered.filter((s) => s.answers![q.id] === q.correctAnswer).length;
      const pct = finished.length ? Math.round((correct / finished.length) * 100) : 0;
      return { q, index, correct, pct };
    })
    .sort((a, b) => a.pct - b.pct);

  const handleExport = () => {
    const header = [
      t.csvName,
      t.csvEmail,
      t.status,
      t.mcqScore,
      t.practicalScore,
      t.totalScore,
      t.integrityScore,
      t.tabSwitches,
      t.copyPasteCount,
      t.cameraAudioViolations,
      t.csvStarted,
      ...mcqQuestions.map((_, i) => `Q${i + 1}`),
    ];
    const rows = detail.submissions.map((s) => [
      s.candidateName,
      s.candidateEmail,
      s.status,
      s.mcqScore,
      s.practicalScore,
      s.totalScore,
      s.integrityScore,
      s.tabSwitches,
      s.copyPasteCount,
      s.cameraAudioViolations,
      new Date(s.startedAt).toLocaleString('en-GB'),
      ...mcqQuestions.map((q) => {
        const a = s.answers?.[q.id];
        if (!a) return '';
        return a === q.correctAnswer ? `${a} ✓` : `${a} ✗`;
      }),
    ]);
    // BOM so Excel opens Georgian text correctly.
    const csv = '\ufeff' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60) || 'exam'}-results.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 mb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs font-black uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <BarChart3 className="w-4 h-4" />
          {t.classSummary}
        </p>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
        >
          <Download className="w-3.5 h-3.5" />
          {t.exportCsv}
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center mb-4">
        <div>
          <p className="text-[10px] text-slate-400">{t.finishedCount}</p>
          <p className="text-lg font-black">
            {finished.length}/{detail.submissions.length}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-400">{t.avgScore}</p>
          <p className="text-lg font-black text-cyan-600 dark:text-cyan-400">{avg ?? '—'}</p>
        </div>
        <div>
          <p className="text-[10px] text-slate-400">{t.highLow}</p>
          <p className="text-lg font-black">
            {high ?? '—'} / {low ?? '—'}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-400">{t.flaggedCount}</p>
          <p className="text-lg font-black text-rose-600 dark:text-rose-400">{flagged}</p>
        </div>
      </div>
      {finished.length > 0 && questionStats.length > 0 && (
        <>
          <p className="text-[11px] font-bold text-slate-500 mb-2">{t.questionStats}</p>
          <ul className="space-y-1.5">
            {questionStats.map(({ q, index, correct, pct }) => (
              <li key={q.id} className="text-xs">
                <div className="flex items-center justify-between gap-3 mb-0.5">
                  <span className="truncate text-slate-700 dark:text-slate-300">
                    {index + 1}. {q.question}
                  </span>
                  <span className="shrink-0 font-bold text-slate-500">
                    {t.correctPct}: {correct}/{finished.length} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${pct < 40 ? 'bg-rose-500' : pct < 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// Right-hand column of the create form on desktop: a live summary of what
// will be generated, plus a short "how it works" for the teacher. Stacks
// under the form on mobile.
function CreateSidePanel({ form, t }: { form: typeof emptyForm; t: Dict }) {
  const words = form.rawContent.trim() ? form.rawContent.trim().split(/\s+/).length : 0;
  const totalQuestions = form.mcqCount + (form.includePracticalQuestion ? 1 : 0) + (form.includeCodeQuestion ? 1 : 0);
  const steps = [t.howStep1, t.howStep2, t.howStep3, t.howStep4];
  const row = (label: string, value: string, ok = true) => (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
      <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
      <span className={`text-xs font-bold text-right ${ok ? 'text-slate-900 dark:text-white' : 'text-amber-600 dark:text-amber-400'}`}>{value}</span>
    </div>
  );
  return (
    <aside className="space-y-4 lg:sticky lg:top-24">
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 shadow-md shadow-slate-200/40 dark:shadow-none p-6">
        <h3 className="text-sm font-black tracking-wide mb-3 flex items-center gap-1.5">
          <ClipboardList className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          {t.summaryTitle}
        </h3>
        <p className="text-base font-black text-slate-900 dark:text-white mb-1 break-words">{form.title.trim() || t.summaryUntitled}</p>
        {form.topic.trim() && <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 break-words">{form.topic}</p>}
        {row(t.summaryQuestions, String(totalQuestions))}
        {row(t.summaryDuration, `${form.durationMinutes} ${t.summaryMinutes}`)}
        {row(t.summaryPerQuestion, totalQuestions > 0 ? `≈ ${Math.max(1, Math.round((form.durationMinutes * 60) / totalQuestions))} ${t.summarySeconds}` : '—')}
        {row(t.summaryMaterial, words > 0 ? t.summaryMaterialWords(words) : t.summaryMaterialNone, words > 0)}
        {row(t.summaryShuffle, '✓')}
      </div>
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 shadow-md shadow-slate-200/40 dark:shadow-none p-6">
        <h3 className="text-sm font-black tracking-wide mb-3 flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          {t.howTitle}
        </h3>
        <ol className="space-y-3">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <span className="shrink-0 w-5 h-5 rounded-full bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 font-black text-[11px] flex items-center justify-center">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}

function SubmissionCard({ sub, t, lang, evidenceRetentionDays, onError }: { sub: ExamSubmissionRow; t: typeof dict[SupportedLocale]; lang: SupportedLocale; evidenceRetentionDays?: number; onError: (msg: string) => void }) {
  const [downloading, setDownloading] = useState(false);
  const [choosingLanguage, setChoosingLanguage] = useState(false);
  const [generatingRetest, setGeneratingRetest] = useState(false);
  const [retestDone, setRetestDone] = useState(false);

  // The teacher picks the report language (Georgian or English) each time
  // before the PDF is downloaded.
  const handleDownload = async (reportLang: 'ka' | 'en') => {
    setChoosingLanguage(false);
    setDownloading(true);
    try {
      const blob = await downloadExamReport(sub.id, reportLang);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `exam-report-${sub.candidateName.trim().replace(/[\\/:*?"<>|\s]+/g, '-') || sub.id}-${reportLang}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      onError(t.genericError);
    } finally {
      setDownloading(false);
    }
  };

  const handleGenerateRetest = async () => {
    setGeneratingRetest(true);
    try {
      await generateAdaptiveRetest(sub.id);
      setRetestDone(true);
    } catch (err: any) {
      onError(err?.response?.data?.message ?? t.genericError);
    } finally {
      setGeneratingRetest(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-white">{sub.candidateName}</p>
          <p className="text-[11px] text-slate-400">{sub.candidateEmail}</p>
        </div>
        <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded border ${SUBMISSION_BADGE[sub.status]}`}>
          {sub.status === 'IN_PROGRESS' ? t.inProgress : sub.status === 'FLAGGED' ? t.flagged : t.completed}
        </span>
      </div>
      <EvidenceGallery submissionId={sub.id} count={sub._count?.evidence} lang={lang} retentionDays={evidenceRetentionDays} />
      {sub.status !== 'IN_PROGRESS' && (
        <>
          <div className="grid grid-cols-3 sm:grid-cols-7 gap-2 text-center mb-2">
            <div>
              <p className="text-[10px] text-slate-400">{t.mcqScore}</p>
              <p className="text-sm font-black">{sub.mcqScore ?? '—'}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.practicalScore}</p>
              <p className="text-sm font-black">{sub.practicalScore ?? '—'}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.totalScore}</p>
              <p className="text-sm font-black text-cyan-600 dark:text-cyan-400">{sub.totalScore ?? '—'}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.integrityScore}</p>
              <p className="text-sm font-black">{sub.integrityScore ?? '—'}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.tabSwitches}/{t.copyPasteCount}</p>
              <p className="text-sm font-black">{sub.tabSwitches}/{sub.copyPasteCount}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.cameraAudioViolations}</p>
              <p className="text-sm font-black">{sub.cameraAudioViolations}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">{t.aiTextScore}</p>
              <p className="text-sm font-black">{sub.aiTextScore != null ? `${sub.aiTextScore}%` : '—'}</p>
            </div>
          </div>
          {sub.aiEvaluation && (
            <p className="text-xs text-slate-500 dark:text-slate-400 italic mb-3">
              {t.aiFeedback}: {sub.aiEvaluation}
            </p>
          )}

          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-3 mb-3">
            <p className="text-[11px] font-black uppercase tracking-wide text-slate-500 mb-1.5">{t.studyGuideTitle}</p>
            {sub.studyGuide ? (
              <>
                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">{t.weakTopics}:</p>
                <ul className="list-disc list-inside text-xs text-slate-500 dark:text-slate-400 mb-2">
                  {sub.studyGuide.weakTopics.map((topic, i) => (
                    <li key={i}>{topic}</li>
                  ))}
                </ul>
                <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{sub.studyGuide.generatedGuideText}</p>
                {sub.studyGuide.retestExamSessionId && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold mt-2">{t.retestGenerated}</p>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400">{t.noStudyGuide}</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {choosingLanguage ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/5 px-3 py-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{t.reportLanguageQuestion}</span>
                <button
                  type="button"
                  onClick={() => handleDownload('ka')}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-cyan-600 text-white hover:bg-cyan-700"
                >
                  {t.reportLangKa}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('en')}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-cyan-600 text-white hover:bg-cyan-700"
                >
                  {t.reportLangEn}
                </button>
                <button
                  type="button"
                  onClick={() => setChoosingLanguage(false)}
                  className="text-xs font-bold px-2 py-1.5 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  {t.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setChoosingLanguage(true)}
                disabled={downloading}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {downloading ? t.downloading : t.downloadReport}
              </button>
            )}
            {sub.studyGuide && !sub.studyGuide.retestExamSessionId && !retestDone && (
              <button
                type="button"
                onClick={handleGenerateRetest}
                disabled={generatingRetest}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 disabled:opacity-60"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {generatingRetest ? t.generatingRetest : t.generateRetest}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function ExamProctoringTab({ lang }: { lang: SupportedLocale }) {
  const t = dict[lang];
  const [sessions, setSessions] = useState<ExamSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExamSessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<'candidate' | 'questions' | 'embed' | 'results'>('candidate');
  const [setupPlatform, setSetupPlatform] = useState<SetupGuidePlatform>('wordpress');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState(emptyForm);
  const [preset, setPreset] = useState<QuestionPreset>('standard');
  const [sourceMode, setSourceMode] = useState<SourceMode>('file');
  const [videoSourceMode, setVideoSourceMode] = useState<VideoSourceMode>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [uploadingSource, setUploadingSource] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getMyExamSessions();
      setSessions(data);
      if (data.length > 0 && !selectedId) setSelectedId(data[0].id);
    } catch {
      setActionError(t.genericError);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setLoadingDetail(true);
    getExamSession(selectedId)
      .then(setDetail)
      .catch(() => setActionError(t.genericError))
      .finally(() => setLoadingDetail(false));
  }, [selectedId, t.genericError]);

  const handlePresetClick = (p: QuestionPreset) => {
    setPreset(p);
    setCreateForm((f) => ({ ...f, mcqCount: PRESET_COUNTS[p] }));
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSource(true);
    setCreateError(null);
    try {
      const rawContent = await parseExamSourceFile(file);
      setCreateForm((f) => ({ ...f, rawContent }));
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'Unable to parse this file.');
    } finally {
      setUploadingSource(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVideoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSource(true);
    setCreateError(null);
    try {
      const rawContent = await parseExamSourceVideoFile(file);
      setCreateForm((f) => ({ ...f, rawContent }));
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'Unable to transcribe this video.');
    } finally {
      setUploadingSource(false);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  const handleTranscribeYoutube = async () => {
    if (!youtubeUrl.trim()) return;
    setUploadingSource(true);
    setCreateError(null);
    try {
      const rawContent = await parseExamSourceYoutube(youtubeUrl.trim());
      setCreateForm((f) => ({ ...f, rawContent }));
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'Unable to transcribe this video.');
    } finally {
      setUploadingSource(false);
    }
  };

  // Several photographed pages at once — each is read separately and the
  // texts are joined in the order selected.
  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploadingSource(true);
    setCreateError(null);
    try {
      const parts: string[] = [];
      for (const file of files) {
        parts.push(await parseExamSourceImage(file));
      }
      const rawContent = parts.join('\n\n---\n\n');
      setCreateForm((f) => ({ ...f, rawContent }));
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'Unable to analyze this image.');
    } finally {
      setUploadingSource(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const session = await createExamSession({
        title: createForm.title,
        topic: createForm.topic,
        description: createForm.description || undefined,
        rawContent: createForm.rawContent || undefined,
        mcqCount: createForm.mcqCount,
        includeCodeQuestion: createForm.includeCodeQuestion,
        includePracticalQuestion: createForm.includePracticalQuestion,
        showResultsToCandidate: createForm.showResultsToCandidate,
        durationMinutes: createForm.durationMinutes,
      });
      await loadSessions();
      setSelectedId(session.id);
      setShowCreateForm(false);
      setCreateForm(emptyForm);
      setSourceMode('file');
      setVideoSourceMode('youtube');
      setYoutubeUrl('');
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'Unable to create exam.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!detail) return;
    setActionError(null);
    try {
      const nextStatus = detail.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE';
      await updateExamSessionStatus(detail.id, nextStatus);
      const fresh = await getExamSession(detail.id);
      setDetail(fresh);
      setSessions((prev) => prev.map((s) => (s.id === fresh.id ? { ...s, status: fresh.status } : s)));
    } catch {
      setActionError(t.genericError);
    }
  };

  const handleToggleShowResults = async (value: boolean) => {
    if (!detail) return;
    setActionError(null);
    setDetail({ ...detail, showResultsToCandidate: value });
    try {
      await updateExamSessionShowResults(detail.id, value);
    } catch {
      setDetail({ ...detail, showResultsToCandidate: !value });
      setActionError(t.genericError);
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    if (!window.confirm(t.deleteConfirm)) return;
    setActionError(null);
    try {
      await deleteExamSession(detail.id);
      setSessions((prev) => prev.filter((s) => s.id !== detail.id));
      setSelectedId(null);
    } catch {
      setActionError(t.genericError);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://cdc.org.ge';
  const candidateUrl = detail ? `${origin}/exam/${detail.candidateToken}` : '';
  const embedSnippet = detail
    ? `<script src="${origin}/exam-widget.js" data-exam-token="${detail.candidateToken}" defer></script>`
    : '';

  return (
    <div id="exam-proctoring" className="mb-10 scroll-mt-24">
      {/* The page (proctored-exam.tsx) renders the tool title via
          ToolPageHeader; this tab used to repeat the same title, so only
          the how-it-works line stays here. */}
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">{t.subtitle}</p>

      {actionError && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-medium px-4 py-2.5 mb-4 flex items-center justify-between gap-3">
          {actionError}
          <button type="button" onClick={() => setActionError(null)} className="text-red-500/70 hover:text-red-500 font-bold">
            ×
          </button>
        </div>
      )}

      {sessions.length === 0 && !showCreateForm ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-12 text-center">
          <ClipboardList className="w-10 h-10 text-cyan-500 mx-auto mb-4" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{t.noExams}</p>
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="inline-flex items-center gap-1.5 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.createFirst}
          </button>
        </div>
      ) : showCreateForm ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] items-start">
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none p-6 space-y-4 min-w-0">
          {createError && <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-600 dark:text-red-300">{createError}</div>}
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label className={labelClass}>{t.examTitle}</label>
              <input required className={inputClass} value={createForm.title} onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} />
            </div>
            <div>
              <label className={labelClass}>{t.topic}</label>
              <textarea
                required
                rows={2}
                className={inputClass}
                value={createForm.topic}
                onChange={(e) => setCreateForm({ ...createForm, topic: e.target.value })}
                placeholder={t.topicPlaceholder}
              />
            </div>
            <div>
              <label className={labelClass}>{t.description}</label>
              <textarea rows={2} className={inputClass} value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} />
            </div>

            <div>
              <label className={labelClass}>{t.sourceUpload}</label>
              <p className="text-[11px] text-slate-400 mb-2">{t.sourceUploadHint}</p>

              <div className="flex flex-wrap gap-1.5 mb-3">
                {([
                  ['file', t.sourceModeFile, FileText],
                  ['text', t.sourceModeText, Type],
                  ['video', t.sourceModeVideo, Video],
                  ['image', t.sourceModeImage, ImageIcon],
                ] as [SourceMode, string, typeof FileText][]).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSourceMode(mode)}
                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border ${
                      sourceMode === mode
                        ? 'bg-slate-900 dark:bg-cyan-600 text-white border-transparent'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              {sourceMode === 'file' && (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center gap-3">
                <UploadCloud className="w-5 h-5 text-slate-400 shrink-0" />
                <div className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">
                  {createForm.rawContent ? t.sourceAttached : ' '}
                </div>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800 shrink-0">
                  {uploadingSource ? t.uploadingFile : t.uploadFile}
                  <input ref={fileInputRef} type="file" accept=".pdf,.docx,.md,.txt" onChange={handleFileChange} className="hidden" disabled={uploadingSource} />
                </label>
              </div>
              )}

              {sourceMode === 'text' && (
                <textarea
                  rows={8}
                  className={inputClass}
                  value={createForm.rawContent}
                  onChange={(e) => setCreateForm({ ...createForm, rawContent: e.target.value })}
                  placeholder={t.sourceTextPlaceholder}
                />
              )}

              {sourceMode === 'video' && (
                <div>
                  <div className="flex gap-2 mb-2">
                    <button
                      type="button"
                      onClick={() => setVideoSourceMode('youtube')}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border ${
                        videoSourceMode === 'youtube' ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border-cyan-500/30' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {t.sourceVideoYoutubeTab}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoSourceMode('upload')}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border ${
                        videoSourceMode === 'upload' ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border-cyan-500/30' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5" />
                      {t.sourceVideoUploadTab}
                    </button>
                  </div>
                  {videoSourceMode === 'youtube' ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        className={inputClass}
                        value={youtubeUrl}
                        onChange={(e) => setYoutubeUrl(e.target.value)}
                        placeholder={t.sourceVideoYoutubePlaceholder}
                        disabled={uploadingSource}
                      />
                      <button
                        type="button"
                        onClick={handleTranscribeYoutube}
                        disabled={uploadingSource || !youtubeUrl.trim()}
                        className="shrink-0 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-bold px-3 py-2.5 disabled:opacity-50"
                      >
                        {t.sourceVideoTranscribeButton}
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center gap-3">
                      <UploadCloud className="w-5 h-5 text-slate-400 shrink-0" />
                      <div className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">
                        {createForm.rawContent ? t.sourceAttached : ' '}
                      </div>
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800 shrink-0">
                        {t.uploadFile}
                        <input
                          ref={videoInputRef}
                          type="file"
                          accept="video/*,audio/*,.mp4,.mov,.webm,.mp3,.wav,.m4a"
                          onChange={handleVideoFileChange}
                          className="hidden"
                          disabled={uploadingSource}
                        />
                      </label>
                    </div>
                  )}
                  {uploadingSource && <p className="text-[11px] text-slate-400 mt-2">{t.sourceVideoTranscribing}</p>}
                </div>
              )}

              {sourceMode === 'image' && (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center gap-3">
                  <ImageIcon className="w-5 h-5 text-slate-400 shrink-0" />
                  <div className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">
                    {uploadingSource ? t.sourceImageProcessing : createForm.rawContent ? t.sourceAttached : t.sourceImageHint}
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800 shrink-0">
                    {uploadingSource ? t.uploadingFile : t.sourceImageUploadCta}
                    <input ref={imageInputRef} type="file" accept="image/*" multiple onChange={handleImageFileChange} className="hidden" disabled={uploadingSource} />
                  </label>
                </div>
              )}
            </div>

            <div>
              <label className={labelClass}>{t.presetTitle}</label>
              <div className="flex flex-wrap gap-2 mb-3">
                {(['quick', 'standard', 'deep'] as QuestionPreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handlePresetClick(p)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${
                      preset === p ? 'bg-slate-900 dark:bg-cyan-600 text-white border-transparent' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p === 'quick' ? t.presetQuick : p === 'standard' ? t.presetStandard : t.presetDeep}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>{t.mcqCount}</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  className={inputClass}
                  value={createForm.mcqCount}
                  onChange={(e) => setCreateForm({ ...createForm, mcqCount: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className={labelClass}>{t.duration}</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  required
                  className={inputClass}
                  value={createForm.durationMinutes}
                  onChange={(e) => setCreateForm({ ...createForm, durationMinutes: Number(e.target.value) })}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={createForm.includeCodeQuestion}
                onChange={(e) => setCreateForm({ ...createForm, includeCodeQuestion: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-700"
              />
              {t.includeCode}
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={createForm.includePracticalQuestion}
                onChange={(e) => setCreateForm({ ...createForm, includePracticalQuestion: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-700"
              />
              {t.includePractical}
            </label>
            <label className="flex items-start gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={createForm.showResultsToCandidate}
                onChange={(e) => setCreateForm({ ...createForm, showResultsToCandidate: e.target.checked })}
                className="w-4 h-4 mt-0.5 shrink-0 rounded border-slate-300 dark:border-slate-700"
              />
              {t.showResults}
            </label>
            <p className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
              <Shuffle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {t.shuffleNote}
            </p>

            <div className="flex gap-3">
              <button type="button" onClick={() => setShowCreateForm(false)} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-300">
                {t.cancel}
              </button>
              <button type="submit" disabled={creating || uploadingSource} className="flex-1 rounded-lg bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                {creating ? t.creating : t.create}
              </button>
            </div>
          </form>
        </div>
        <CreateSidePanel form={createForm} t={t} />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(s.id);
                    setDetailTab('candidate');
                  }}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                    selectedId === s.id ? 'bg-slate-900 dark:bg-cyan-600 text-white border-transparent' : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  {s.title}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="inline-flex items-center gap-1.5 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              {t.newExam}
            </button>
          </div>

          {loadingDetail ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
          ) : detail ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded border ${STATUS_BADGE[detail.status]}`}>
                  {detail.status === 'ACTIVE' ? t.active : t.closed}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  {detail.submissions.length}
                </span>
                <button
                  type="button"
                  onClick={handleToggleStatus}
                  className="ml-auto text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center gap-1.5"
                >
                  {detail.status === 'ACTIVE' ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  {detail.status === 'ACTIVE' ? t.close : t.reopen}
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.delete}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                {([
                  ['candidate', t.tabCandidate],
                  ['questions', t.tabQuestions],
                  ['embed', t.tabEmbed],
                  ['results', t.tabResults],
                ] as [typeof detailTab, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                      detailTab === key ? 'bg-slate-900 dark:bg-cyan-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {detailTab === 'candidate' && (
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none p-6 space-y-3">
                  <h3 className="text-sm font-black tracking-wide">{t.candidateLinkTitle}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.candidateLinkHint}</p>
                  <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto"><code>{candidateUrl}</code></pre>
                  <CopyButton text={candidateUrl} label={t.copy} copiedLabel={t.copied} />
                  <label className="flex items-start gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={detail.showResultsToCandidate}
                      onChange={(e) => handleToggleShowResults(e.target.checked)}
                      className="w-4 h-4 mt-0.5 shrink-0 rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>
                      {t.showResults}
                      <span className="block font-normal text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t.showResultsHint}</span>
                    </span>
                  </label>
                </div>
              )}

              {detailTab === 'questions' && <QuestionsPanel questions={detail.questions} t={t} />}
              {detailTab === 'embed' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none p-6 space-y-3">
                    <h3 className="text-sm font-black tracking-wide">{t.embedTitle}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.embedHint}</p>
                    <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto"><code>{embedSnippet}</code></pre>
                    <CopyButton text={embedSnippet} label={t.copy} copiedLabel={t.copied} />
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none p-6">
                    <h3 className="text-sm font-black tracking-wide mb-4">{t.setupGuideTitle}</h3>
                    <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 mb-4">
                      {([
                        ['wordpress', t.setupWordpress],
                        ['shopify', t.setupShopify],
                        ['html', t.setupHtml],
                      ] as [SetupGuidePlatform, string][]).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSetupPlatform(key)}
                          className={`text-xs font-bold px-3 py-1.5 rounded-lg ${
                            setupPlatform === key ? 'bg-slate-900 dark:bg-cyan-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <ol className="space-y-2.5 list-decimal list-inside">
                      {(setupPlatform === 'wordpress' ? t.setupWordpressSteps : setupPlatform === 'shopify' ? t.setupShopifySteps : t.setupHtmlSteps).map((step) => (
                        <li key={step} className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}

              {detailTab === 'results' && (
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none p-6">
                  <h3 className="text-sm font-black tracking-wide mb-4 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-slate-400" />
                    {t.submissionsTitle}
                  </h3>
                  {detail.submissions.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{t.noSubmissions}</p>
                  ) : (
                    <div className="space-y-3">
                      <ClassAnalytics detail={detail} t={t} />
                      {detail.submissions.map((sub) => (
                        <SubmissionCard key={sub.id} sub={sub} t={t} lang={lang} evidenceRetentionDays={detail.evidenceRetentionDays} onError={setActionError} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
