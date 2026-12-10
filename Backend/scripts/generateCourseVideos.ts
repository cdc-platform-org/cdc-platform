/**
 * Generates lesson videos with Sonia's voice (en-GB-SoniaNeural) from course materials
 * (AI Business English by default, or any DB course via --course-title / --course-id).
 *
 * Usage (from Backend/):
 *   npx ts-node --transpile-only scripts/generateCourseVideos.ts --limit 1
 *   npx ts-node --transpile-only scripts/generateCourseVideos.ts
 *   npx ts-node --transpile-only scripts/generateCourseVideos.ts --upload
 *   npx ts-node --transpile-only scripts/generateCourseVideos.ts --course-title "AIA" --upload
 */
import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { prisma } from '../src/lib/prisma';
import { COURSE as BIZ_COURSE, MODULES as BIZ_MODULES } from '../src/data/aiBusinessEnglish/course';
import {
  createBunnyVideo,
  isBunnyConfigured,
  uploadBunnyVideoBinary,
} from '../src/services/integrations/bunnyStreamService';
import {
} from '';

const VOICE = 'en-GB-SoniaNeural';
const WIDTH = 1920;
const HEIGHT = 1080;

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines = 8): string[] {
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
  const repoRoot = path.resolve(__dirname, '..', '..');
  const localWin = path.join(repoRoot, 'scripts', 'tutorial-agent', '.venv', 'Scripts', 'edge-tts.exe');
  if (fs.existsSync(localWin)) return localWin;
  const localUnix = path.join(repoRoot, 'scripts', 'tutorial-agent', '.venv', 'bin', 'edge-tts');
  if (fs.existsSync(localUnix)) return localUnix;
  return 'edge-tts';
}

function synthesizeSonia(text: string, outMp3: string): void {
  const edgeBin = resolveEdgeTts();
  const res = spawnSync(edgeBin, ['--voice', VOICE, '--text', text, '--write-media', outMp3], {
    windowsHide: true,
    encoding: 'utf8',
  });
  if (res.status !== 0 || !fs.existsSync(outMp3)) {
    throw new Error(`edge-tts failed (${res.status}): ${res.stderr || res.stdout}`);
  }
}

function probeDurationSeconds(mediaFile: string): number {
  if (!ffmpegPath) throw new Error('ffmpeg-static binary not found');
  const res = spawnSync(ffmpegPath, ['-i', mediaFile], { windowsHide: true, encoding: 'utf8' });
  const m = String(res.stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 5;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

interface SlideSpec {
  badge: string;
  heading: string;
  bullets: string[];
  narration: string;
  accent: string;
}

async function renderSlidePng(slide: SlideSpec, index: number, total: number, outPng: string): Promise<void> {
  const headingLines = wrapLines(slide.heading, 44, 2);
  let y = 260;

  const headingSvg = headingLines
    .map((line, idx) => {
      const ly = y + idx * 66;
      return `<text x="120" y="${ly}" font-family="Segoe UI, Arial, sans-serif" font-size="52" font-weight="700" fill="#F8FAFC">${escapeXml(line)}</text>`;
    })
    .join('\n');

  y += headingLines.length * 66 + 44;

  const bulletsSvg: string[] = [];
  for (const bullet of slide.bullets) {
    const wrapped = wrapLines(bullet, 68, 4);
    wrapped.forEach((line, lIdx) => {
      const prefix = lIdx === 0 ? '•  ' : '    ';
      bulletsSvg.push(
        `<text x="130" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="${lIdx === 0 ? '500' : '400'}" fill="#E2E8F0">${escapeXml(prefix + line)}</text>`
      );
      y += 48;
    });
    y += 18;
  }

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
  <rect x="120" y="118" width="420" height="44" rx="22" fill="${slide.accent}" fill-opacity="0.18"/>
  <text x="144" y="147" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="1.2" fill="${slide.accent}">${escapeXml(slide.badge.toUpperCase())}</text>
  <text x="${WIDTH - 140}" y="147" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="600" fill="#94A3B8">CDC Academy • Slide ${index + 1} / ${total}</text>
  ${headingSvg}
  ${bulletsSvg.join('\n  ')}
  <text x="120" y="${HEIGHT - 104}" font-family="Segoe UI, Arial, sans-serif" font-size="22" fill="#64748B">AI Business English • Narrated by Sonia (UK English)</text>
</svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outPng);
}

async function renderLessonMp4(slides: SlideSpec[], outMp4: string): Promise<number> {
  if (!ffmpegPath) throw new Error('ffmpeg-static binary not found');
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-lesson-vid-'));
  try {
    const segmentFiles: string[] = [];
    let totalSeconds = 0;

    for (let i = 0; i < slides.length; i++) {
      const png = path.join(tmpDir, `slide_${i}.png`);
      const mp3 = path.join(tmpDir, `audio_${i}.mp3`);
      const seg = path.join(tmpDir, `seg_${i}.mp4`);

      await renderSlidePng(slides[i], i, slides.length, png);
      synthesizeSonia(slides[i].narration, mp3);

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

function buildBusinessEnglishSlides(moduleTitle: string, lesson: (typeof BIZ_MODULES)[number]['lessons'][number]): SlideSpec[] {
  return [
    {
      badge: moduleTitle,
      heading: lesson.title,
      bullets: [lesson.summary, `Lesson focus: ${lesson.topics.join(', ')}`],
      narration: `Welcome to ${moduleTitle}. Today's lesson is: ${lesson.title}. ${lesson.summary}`,
      accent: '#38BDF8',
    },
    {
      badge: 'Learning Objectives',
      heading: 'What You Will Master',
      bullets: lesson.objectives,
      narration: `By the end of this lesson, you will be able to: ${lesson.objectives.join('. And ')}.`,
      accent: '#34D399',
    },
    {
      badge: 'Core Vocabulary & Frames',
      heading: 'Key Business English Concepts',
      bullets: lesson.topics.map((t) => `Key focus area: ${t}`),
      narration: `Let's look at the core concepts for this session: ${lesson.topics.join(', ')}. Pay close attention to clarity, tone, and concise structure.`,
      accent: '#A78BFA',
    },
    {
      badge: 'Real-World Example',
      heading: 'In Practice',
      bullets: [lesson.example],
      narration: `Here is how this works in a real business scenario. ${lesson.example}`,
      accent: '#FBBF24',
    },
    {
      badge: 'Action & Homework',
      heading: 'Your Practical Assignment',
      bullets: [
        ...lesson.practice.map((p) => `${p.type.replace('_', ' ')}: ${p.description}`),
        `Deliverable: ${lesson.homework[0]} (${lesson.homework[1]})`,
      ],
      narration: `Now it is your turn to practice. ${lesson.homework[0]}. Your deliverable is: ${lesson.homework[1]}. Good luck, and see you in the next lesson.`,
      accent: '#F472B6',
    },
  ];
}

async function main() {
  const upload = flag('upload');
  const overwrite = flag('overwrite');
  const limit = Number(arg('limit') || '0');
  const customTitle = arg('course-title');
  const customId = arg('course-id');

  const repoRoot = path.resolve(__dirname, '..', '..');
  const outDir = path.join(repoRoot, 'artifacts', 'course-videos', customTitle ? 'custom-course' : 'ai-business-english');
  fs.mkdirSync(outDir, { recursive: true });

  if (upload && !isBunnyConfigured()) {
    throw new Error('Bunny Stream credentials are missing in Backend/.env');
  }

  // Find course in DB (so we can also attach bunnyVideoId when --upload is passed)
  const dbCourse = await prisma.course.findFirst({
    where: customId
      ? { id: customId }
      : customTitle
        ? { OR: [{ titleEn: { contains: customTitle, mode: 'insensitive' } }, { title: { contains: customTitle, mode: 'insensitive' } }] }
        : { titleEn: BIZ_COURSE.titleEn },
    include: {
      sections: {
        orderBy: { order: 'asc' },
        include: { lessons: { orderBy: { order: 'asc' } } },
      },
    },
  });

  if (customTitle || customId) {
    if (!dbCourse) throw new Error(`Course not found in database for "${customTitle || customId}"`);
    console.log(`Loaded DB course: ${dbCourse.titleEn || dbCourse.title} (${dbCourse.sections.length} sections)`);

    let processed = 0;
    for (const sec of dbCourse.sections) {
      for (const les of sec.lessons) {
        if (limit > 0 && processed >= limit) break;
        if (upload && les.bunnyVideoId && !overwrite) {
          console.log(`[skip] ${les.titleEn || les.title} already has bunnyVideoId=${les.bunnyVideoId}`);
          continue;
        }
        const title = les.titleEn || les.title;
        const secTitle = sec.titleEn || sec.title;
        const slides: SlideSpec[] = [
          {
            badge: secTitle,
            heading: title,
            bullets: [les.assignmentPromptEn || les.assignmentPrompt || `Module lesson: ${title}`],
            narration: `Welcome to ${secTitle}. In this lesson, we cover ${title}. ${les.assignmentPromptEn || ''}`,
            accent: '#38BDF8',
          },
          {
            badge: 'Practice & Application',
            heading: 'Key Takeaways & Next Steps',
            bullets: [
              les.assignmentPromptEn || les.assignmentPrompt || 'Review the lesson notes and apply the workflow inside the platform.',
              'Use the AI Course Mentor anytime for live feedback and Q&A.',
            ],
            narration: `To apply what you have learned in ${title}, complete your practical task and use the AI Course Mentor for feedback. See you in the next lesson.`,
            accent: '#34D399',
          },
        ];

        const slug = `${String(sec.order + 1).padStart(2, '0')}-${String(les.order + 1).padStart(2, '0')}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
        const mp4Path = path.join(outDir, `${slug}.mp4`);
        console.log(`[render] ${title} -> ${mp4Path}`);
        const durationSeconds = await renderLessonMp4(slides, mp4Path);

        if (upload) {
          const videoId = await createBunnyVideo(`${dbCourse.titleEn || dbCourse.title} — ${title}`);
          await uploadBunnyVideoBinary(videoId, fs.readFileSync(mp4Path));
          await prisma.lesson.update({
            where: { id: les.id },
            data: {
              bunnyVideoId: videoId,
              durationSeconds,
            },
          });
          }
          console.log(`[uploaded] ${title} -> bunnyVideoId=${videoId} (${durationSeconds}s)`);
        }
        processed++;
      }
    }
    return;
  }

  // Default: AI Business English rich curriculum
  const dbLessonsByTitle = new Map<string, { id: string; bunnyVideoId: string | null }>();
  if (dbCourse) {
    for (const s of dbCourse.sections) {
      for (const l of s.lessons) {
        dbLessonsByTitle.set((l.titleEn || l.title).trim().toLowerCase(), { id: l.id, bunnyVideoId: l.bunnyVideoId });
      }
    }
    console.log(`Matched DB course "${dbCourse.titleEn}" (${dbLessonsByTitle.size} lessons in DB).`);
  } else {
    console.log('Note: AI Business English course is not seeded in DB yet; rendering local MP4 files.');
  }

  let processed = 0;
  for (let mIdx = 0; mIdx < BIZ_MODULES.length; mIdx++) {
    const mod = BIZ_MODULES[mIdx];
    for (let lIdx = 0; lIdx < mod.lessons.length; lIdx++) {
      if (limit > 0 && processed >= limit) break;
      const lesson = mod.lessons[lIdx];
      const dbLes = dbLessonsByTitle.get(lesson.title.trim().toLowerCase());

      if (upload && dbLes?.bunnyVideoId && !overwrite) {
        console.log(`[skip] "${lesson.title}" already has bunnyVideoId=${dbLes.bunnyVideoId}`);
        continue;
      }

      const slug = `m${mIdx + 1}-l${lIdx + 1}-${lesson.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
      const mp4Path = path.join(outDir, `${slug}.mp4`);
      console.log(`[render] (${processed + 1}) ${mod.title} -> ${lesson.title}`);
      const slides = buildBusinessEnglishSlides(mod.title, lesson);
      const durationSeconds = await renderLessonMp4(slides, mp4Path);
      console.log(`   -> Saved ${mp4Path} (${durationSeconds}s, voice=${VOICE})`);

      if (upload) {
        if (!dbLes) {
          console.warn(`   -> Skipping Bunny upload for "${lesson.title}": lesson not found in DB (run seedAiBusinessEnglish.ts --course --apply first).`);
        } else {
          const videoId = await createBunnyVideo(`${BIZ_COURSE.titleEn} — ${lesson.title}`);
          await uploadBunnyVideoBinary(videoId, fs.readFileSync(mp4Path));
          await prisma.lesson.update({
            where: { id: dbLes.id },
            data: {
              bunnyVideoId: videoId,
              durationSeconds,
            },
          });
          }
          console.log(`   -> Uploaded to Bunny Stream: bunnyVideoId=${videoId}`);
        }
      }
      processed++;
    }

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

