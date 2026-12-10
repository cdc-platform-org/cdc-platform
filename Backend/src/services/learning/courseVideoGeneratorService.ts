import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import sharp from 'sharp';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import ffmpegPath from 'ffmpeg-static';
import { prisma } from '../../lib/prisma';
import { COURSE as BIZ_COURSE, MODULES as BIZ_MODULES } from '../../data/aiBusinessEnglish/course';
import {
  createBunnyVideo,
  isBunnyConfigured,
  uploadBunnyVideoBinary,
} from '../integrations/bunnyStreamService';
import {
  isSubtitlePipelineConfigured,
  regenerateLessonSubtitles,
} from './subtitleService';

export type VideoLanguage = 'en' | 'ka';

const VOICES: Record<VideoLanguage, string> = {
  en: 'en-GB-SoniaNeural',
  ka: 'ka-GE-EkaNeural',
};

const WIDTH = 1920;
const HEIGHT = 1080;

interface SlideSpec {
  badge: string;
  heading: string;
  bullets: string[];
  narration: string;
  accent: string;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines = 7): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function resolveEdgeTts(): string {
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');
  const localWin = path.join(repoRoot, 'scripts', 'tutorial-agent', '.venv', 'Scripts', 'edge-tts.exe');
  if (fs.existsSync(localWin)) return localWin;
  const localUnix = path.join(repoRoot, 'scripts', 'tutorial-agent', '.venv', 'bin', 'edge-tts');
  if (fs.existsSync(localUnix)) return localUnix;
  return 'edge-tts';
}

function synthesizeSpeech(text: string, language: VideoLanguage, outMp3: string): void {
  const edgeBin = resolveEdgeTts();
  const voice = VOICES[language] || VOICES.en;
  const res = spawnSync(edgeBin, ['--voice', voice, '--text', text, '--write-media', outMp3], {
    windowsHide: true,
    encoding: 'utf8',
  });
  if (res.status !== 0 || !fs.existsSync(outMp3)) {
    throw new Error(`edge-tts (${voice}) failed (${res.status}): ${res.stderr || res.stdout}`);
  }
}

function probeDurationSeconds(mediaFile: string): number {
  if (!ffmpegPath) throw new Error('ffmpeg-static binary not found');
  const res = spawnSync(ffmpegPath, ['-i', mediaFile], { windowsHide: true, encoding: 'utf8' });
  const m = String(res.stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 5;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function renderSlidePng(
  courseTitle: string,
  slide: SlideSpec,
  index: number,
  total: number,
  language: VideoLanguage,
  outPng: string
): Promise<void> {
  const headingLines = wrapLines(slide.heading, 42, 2);
  let y = 260;

  const headingSvg = headingLines
    .map((line, idx) => {
      const ly = y + idx * 66;
      return `<text x="120" y="${ly}" font-family="Noto Sans Georgian, Noto Sans, Sylfaen, Arial, sans-serif" font-size="50" font-weight="700" fill="#F8FAFC">${escapeXml(line)}</text>`;
    })
    .join('\n');

  y += headingLines.length * 66 + 44;

  const bulletsSvg: string[] = [];
  for (const bullet of slide.bullets.filter(Boolean)) {
    const wrapped = wrapLines(bullet, 64, 4);
    wrapped.forEach((line, lIdx) => {
      const prefix = lIdx === 0 ? '•  ' : '    ';
      bulletsSvg.push(
        `<text x="130" y="${y}" font-family="Noto Sans Georgian, Noto Sans, Sylfaen, Arial, sans-serif" font-size="33" font-weight="${lIdx === 0 ? '500' : '400'}" fill="#E2E8F0">${escapeXml(prefix + line)}</text>`
      );
      y += 48;
    });
    y += 18;
  }

  const slideLabel = language === 'ka' ? `სლაიდი ${index + 1} / ${total}` : `Slide ${index + 1} / ${total}`;
  const footerLabel =
    language === 'ka'
      ? `${courseTitle} • გახმოვანებულია AI ლექტორის მიერ`
      : `${courseTitle} • Narrated by Sonia (UK English)`;

  const svg = `<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1120"/>
      <stop offset="100%" stop-color="#1E293B"/>
    </linearGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <rect x="80" y="72" width="${WIDTH - 160}" height="${HEIGHT - 144}" rx="28" fill="#0F172A" stroke="#334155" stroke-width="2"/>
  <rect x="80" y="72" width="12" height="${HEIGHT - 144}" rx="6" fill="${slide.accent}"/>
  <rect x="120" y="118" width="560" height="44" rx="22" fill="${slide.accent}" fill-opacity="0.18"/>
  <text x="144" y="147" font-family="Noto Sans Georgian, Noto Sans, Sylfaen, Arial, sans-serif" font-size="21" font-weight="700" letter-spacing="1" fill="${slide.accent}">${escapeXml(slide.badge.slice(0, 42))}</text>
  <text x="${WIDTH - 140}" y="147" text-anchor="end" font-family="Noto Sans Georgian, Noto Sans, Sylfaen, Arial, sans-serif" font-size="21" font-weight="600" fill="#94A3B8">CDC Academy • ${escapeXml(slideLabel)}</text>
  ${headingSvg}
  ${bulletsSvg.join('\n  ')}
  <text x="120" y="${HEIGHT - 104}" font-family="Noto Sans Georgian, Noto Sans, Sylfaen, Arial, sans-serif" font-size="21" fill="#64748B">${escapeXml(footerLabel)}</text>
</svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outPng);
}

async function renderSlidesToMp4(
  courseTitle: string,
  slides: SlideSpec[],
  language: VideoLanguage,
  outMp4: string
): Promise<number> {
  if (!ffmpegPath) throw new Error('ffmpeg-static binary not found');
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-course-vid-'));
  try {
    const segmentFiles: string[] = [];
    let totalSeconds = 0;

    for (let i = 0; i < slides.length; i++) {
      const png = path.join(tmpDir, `slide_${i}.png`);
      const mp3 = path.join(tmpDir, `audio_${i}.mp3`);
      const seg = path.join(tmpDir, `seg_${i}.mp4`);

      await renderSlidePng(courseTitle, slides[i], i, slides.length, language, png);
      synthesizeSpeech(slides[i].narration, language, mp3);

      const dur = probeDurationSeconds(mp3) + 0.8;
      totalSeconds += dur;

      const ff = spawnSync(
        ffmpegPath,
        [
          '-y',
          '-loop', '1',
          '-framerate', '25',
          '-i', png,
          '-i', mp3,
          '-t', dur.toFixed(2),
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '22',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-ar', '44100',
          '-shortest',
          seg,
        ],
        { windowsHide: true, encoding: 'utf8' }
      );
      if (ff.status !== 0) throw new Error(`ffmpeg segment failed: ${ff.stderr}`);
      segmentFiles.push(seg);
    }

    const listTxt = path.join(tmpDir, 'concat.txt');
    fs.writeFileSync(
      listTxt,
      segmentFiles.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'),
      'utf8'
    );

    const concat = spawnSync(
      ffmpegPath,
      ['-y', '-f', 'concat', '-safe', '0', '-i', listTxt, '-c', 'copy', outMp4],
      { windowsHide: true, encoding: 'utf8' }
    );
    if (concat.status !== 0) throw new Error(`ffmpeg concat failed: ${concat.stderr}`);

    return Math.round(totalSeconds);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}

function buildSlidesForLesson(params: {
  language: VideoLanguage;
  courseTitle: string;
  sectionTitle: string;
  lessonTitle: string;
  lessonTitleEn?: string | null;
  assignmentPrompt?: string | null;
  conspectus?: string | null;
}): SlideSpec[] {
  const { language } = params;
  const normalizedTitle = (params.lessonTitleEn || params.lessonTitle).trim().toLowerCase();

  // Rich English curriculum match (AI Business English)
  if (
    language === 'en' &&
    (params.courseTitle.toLowerCase().includes('business english') || params.courseTitle === BIZ_COURSE.titleEn)
  ) {
    for (const mod of BIZ_MODULES) {
      const found = mod.lessons.find((l) => l.title.trim().toLowerCase() === normalizedTitle);
      if (found) {
        return [
          {
            badge: mod.title,
            heading: found.title,
            bullets: [found.summary, `Topics: ${found.topics.join(', ')}`],
            narration: `Welcome to ${mod.title}. Today's lesson is: ${found.title}. ${found.summary}`,
            accent: '#38BDF8',
          },
          {
            badge: 'Learning Objectives',
            heading: 'What You Will Master',
            bullets: found.objectives,
            narration: `By the end of this lesson, you will be able to: ${found.objectives.join('. And ')}.`,
            accent: '#34D399',
          },
          {
            badge: 'Core Vocabulary & Frames',
            heading: 'Key Business English Concepts',
            bullets: found.topics.map((t) => `Focus area: ${t}`),
            narration: `Let's examine the core concepts: ${found.topics.join(', ')}. Focus on clarity, tone, and structured delivery.`,
            accent: '#A78BFA',
          },
          {
            badge: 'Real-World Example',
            heading: 'In Practice',
            bullets: [found.example],
            narration: `Here is how this applies in a real business scenario. ${found.example}`,
            accent: '#FBBF24',
          },
          {
            badge: 'Action & Homework',
            heading: 'Your Practical Assignment',
            bullets: [
              ...found.practice.map((p) => `${p.type.replace('_', ' ')}: ${p.description}`),
              `Deliverable: ${found.homework[0]} (${found.homework[1]})`,
            ],
            narration: `Now it is your turn to practice. ${found.homework[0]}. Your deliverable is: ${found.homework[1]}. See you in the next lesson.`,
            accent: '#F472B6',
          },
        ];
      }
    }
  }

  const notesLines = (params.conspectus || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*|^\*\s*|^-\s*/g, '').trim())
    .filter((l) => l.length > 10)
    .slice(0, 4);

  if (language === 'ka') {
    const slides: SlideSpec[] = [
      {
        badge: params.sectionTitle,
        heading: params.lessonTitle,
        bullets: [
          `მოდული: ${params.sectionTitle}`,
          params.assignmentPrompt || `${params.lessonTitle} — პრაქტიკული მიმოხილვა და მთავარი პრინციპები.`,
        ],
        narration: `მოგესალმებით მოდულში: ${params.sectionTitle}. დღევანდელი გაკვეთილის თემაა: ${params.lessonTitle}. ${params.assignmentPrompt || ''}`,
        accent: '#38BDF8',
      },
    ];

    if (notesLines.length > 0) {
      slides.push({
        badge: 'ძირითადი საკითხები',
        heading: 'რა უნდა დაიმახსოვროთ',
        bullets: notesLines,
        narration: `განვიხილოთ მთავარი საკითხები: ${notesLines.join('. ')}.`,
        accent: '#34D399',
      });
    }

    slides.push({
      badge: 'პრაქტიკული დავალება',
      heading: 'შემდეგი ნაბიჯი და პრაქტიკა',
      bullets: [
        params.assignmentPrompt || 'გამოიყენეთ მიღებული ცოდნა პრაქტიკულ სავარჯიშოში.',
        'კითხვების შემთხვევაში ნებისმიერ დროს შეგიძლიათ მიმართოთ AI კურსის მენტორს.',
      ],
      narration: `პრაქტიკული ნაწილისთვის: ${params.assignmentPrompt || 'შეასრულეთ გაკვეთილის დავალება თქვენს სამუშაო სივრცეში'}. გახსოვდეთ, რომ AI კურსის მენტორი მუდამ მზადაა დაგეხმაროთ. შევხვდებით შემდეგ გაკვეთილზე.`,
      accent: '#FBBF24',
    });

    return slides;
  }

  // English general fallback
  const slides: SlideSpec[] = [
    {
      badge: params.sectionTitle,
      heading: params.lessonTitle,
      bullets: [
        `Module: ${params.sectionTitle}`,
        params.assignmentPrompt || `Core walkthrough and practical workflow for ${params.lessonTitle}.`,
      ],
      narration: `Welcome to ${params.sectionTitle}. In this lesson, we will cover ${params.lessonTitle}. ${params.assignmentPrompt || ''}`,
      accent: '#38BDF8',
    },
  ];

  if (notesLines.length > 0) {
    slides.push({
      badge: 'Core Concepts',
      heading: 'Key Takeaways',
      bullets: notesLines,
      narration: `Here are the core concepts you need to know for ${params.lessonTitle}: ${notesLines.join('. ')}.`,
      accent: '#34D399',
    });
  }

  slides.push({
    badge: 'Practice & Application',
    heading: 'Practical Assignment',
    bullets: [
      params.assignmentPrompt || 'Apply the concepts from this lesson in a real workflow.',
      'Use the AI Course Mentor anytime for live feedback, Q&A, and review.',
    ],
    narration: `To put ${params.lessonTitle} into practice: ${params.assignmentPrompt || 'complete the practical exercise inside your workspace'}. Remember, you can consult the AI Course Mentor anytime. See you in the next lesson.`,
    accent: '#FBBF24',
  });

  return slides;
}

export async function generateAndUploadSingleLessonVideo(
  lessonId: string,
  language: VideoLanguage = 'en'
): Promise<{
  lessonId: string;
  bunnyVideoId: string;
  durationSeconds: number;
  language: VideoLanguage;
}> {
  if (!isBunnyConfigured()) {
    throw new Error('Bunny Stream is not configured on the server.');
  }

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      section: {
        include: {
          course: true,
        },
      },
    },
  });
  if (!lesson) throw new Error('Lesson not found.');

  const courseTitle =
    language === 'ka'
      ? lesson.section.course.title || lesson.section.course.titleEn || 'CDC Course'
      : lesson.section.course.titleEn || lesson.section.course.title;
  const sectionTitle =
    language === 'ka'
      ? lesson.section.title || lesson.section.titleEn || 'Module'
      : lesson.section.titleEn || lesson.section.title;
  const lessonTitle =
    language === 'ka'
      ? lesson.title || lesson.titleEn || 'Lesson'
      : lesson.titleEn || lesson.title;

  const slides = buildSlidesForLesson({
    language,
    courseTitle,
    sectionTitle,
    lessonTitle,
    lessonTitleEn: lesson.titleEn,
    assignmentPrompt:
      language === 'ka'
        ? lesson.assignmentPrompt || lesson.assignmentPromptEn
        : lesson.assignmentPromptEn || lesson.assignmentPrompt,
    conspectus:
      language === 'ka'
        ? lesson.conspectusKa || lesson.conspectusEn
        : lesson.conspectusEn || lesson.conspectusKa,
  });

  const tmpMp4 = path.join(os.tmpdir(), `cdc_lesson_${lesson.id}_${language}_${Date.now()}.mp4`);
  try {
    const durationSeconds = await renderSlidesToMp4(courseTitle, slides, language, tmpMp4);
    const bunnyVideoId = await createBunnyVideo(`${courseTitle} — ${lessonTitle} [${language.toUpperCase()}]`);
    const buffer = await fs.promises.readFile(tmpMp4);
    await uploadBunnyVideoBinary(bunnyVideoId, buffer);

    const subtitlesReady = isSubtitlePipelineConfigured();
    await prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        bunnyVideoId,
        durationSeconds,
        subtitlesStatus: subtitlesReady ? 'PENDING' : null,
        subtitlesError: null,
        conspectusStatus: subtitlesReady ? 'PENDING' : null,
        conspectusError: null,
      },
    });

    if (subtitlesReady) {
      regenerateLessonSubtitles(lesson.id, bunnyVideoId).catch((err) => {
        console.error(`[courseVideoGenerator] Subtitle generation failed for lesson ${lesson.id}:`, err);
      });
    }

    return { lessonId: lesson.id, bunnyVideoId, durationSeconds, language };
  } finally {
    await fs.promises.rm(tmpMp4, { force: true }).catch(() => {});
  }
}

const activeCourseJobs = new Set<string>();

export function isCourseVideoGenerationRunning(courseId: string): boolean {
  return activeCourseJobs.has(courseId);
}

export async function generateVideosForCourse(
  courseId: string,
  options: { overwriteExisting?: boolean; language?: VideoLanguage } = {}
): Promise<{ queuedLessons: number; alreadyRunning: boolean; language: VideoLanguage }> {
  const language: VideoLanguage = options.language === 'ka' ? 'ka' : 'en';
  if (!isBunnyConfigured()) {
    throw new Error('Bunny Stream is not configured on the server.');
  }
  if (activeCourseJobs.has(courseId)) {
    return { queuedLessons: 0, alreadyRunning: true, language };
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      sections: {
        orderBy: { order: 'asc' },
        include: {
          lessons: { orderBy: { order: 'asc' } },
        },
      },
    },
  });
  if (!course) throw new Error('Course not found.');

  const targetLessons = course.sections
    .flatMap((s) => s.lessons)
    .filter((l) => options.overwriteExisting || !l.bunnyVideoId);

  if (targetLessons.length === 0) {
    return { queuedLessons: 0, alreadyRunning: false, language };
  }

  activeCourseJobs.add(courseId);

  (async () => {
    try {
      for (const lesson of targetLessons) {
        try {
          console.log(`[courseVideoGenerator] Generating [${language}] video for lesson ${lesson.id}...`);
          const res = await generateAndUploadSingleLessonVideo(lesson.id, language);
          console.log(`[courseVideoGenerator] Completed lesson ${lesson.id} -> bunnyVideoId=${res.bunnyVideoId}`);
        } catch (err) {
          console.error(`[courseVideoGenerator] Failed lesson ${lesson.id}:`, err);
        }
      }
    } finally {
      activeCourseJobs.delete(courseId);
    }
  })();

  return { queuedLessons: targetLessons.length, alreadyRunning: false, language };
}
