/**
 * One lesson's AI narrated video: plans the storyboard (lessonStoryboard.ts, with the template slides below as
 * its fallback), renders it (lessonVideoRender.ts) and uploads to Bunny Stream. Queueing lives in
 * lessonGenerationJobs.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { COURSE as BIZ_COURSE, MODULES as BIZ_MODULES } from '../../data/aiBusinessEnglish/course';
import {
  createBunnyVideo,
  deleteBunnyVideo,
  isBunnyConfigured,
  uploadBunnyVideoBinary,
} from '../integrations/bunnyStreamService';
import {
  isSubtitlePipelineConfigured,
  regenerateLessonSubtitles,
} from './subtitleService';
import { VideoLanguage, renderSlidesToMp4 } from './lessonVideoRender';
import { SlideSpec, planStoryboard } from './lessonStoryboard';
import { lessonVideoIds, withGeneratedVideo } from './lessonVideos';
import { recordDefaultLanguage } from './lessonVideoStore';
import { groundLesson } from '../courseRagGeneration/lessonGrounding';
import { groundingNotes } from '../courseRagGeneration/groundingPrompt';

function buildSlidesForLesson(params: {
  language: VideoLanguage;
  courseTitle: string;
  sectionTitle: string;
  lessonTitle: string;
  lessonTitleEn?: string | null;
  assignmentPrompt?: string | null;
  conspectus?: string | null;
  /** The conspectus is made of verified knowledge sources: the built-in curriculum below must not stand in for them. */
  sourcesOnly?: boolean;
}): SlideSpec[] {
  const { language } = params;
  const normalizedTitle = (params.lessonTitleEn || params.lessonTitle).trim().toLowerCase();

  // Rich English curriculum match (AI Business English)
  if (
    !params.sourcesOnly &&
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
            bullets: [],
            example: [found.example],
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
  language: VideoLanguage = 'en',
  // A batch that only fills gaps: if this language got a video during the render, keep that one.
  options: { keepExisting?: boolean } = {}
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

  // The other language is better source material than none.
  const assignmentPrompt =
    language === 'ka' ? lesson.assignmentPrompt || lesson.assignmentPromptEn : lesson.assignmentPromptEn || lesson.assignmentPrompt;
  // A lesson built from knowledge sources is narrated from them alone, not from notes transcribed from an earlier video.
  const grounding = await groundLesson(lesson);
  const conspectus = grounding
    ? groundingNotes(grounding)
    : language === 'ka' ? lesson.conspectusKa || lesson.conspectusEn : lesson.conspectusEn || lesson.conspectusKa;
  const fallback = buildSlidesForLesson({ language, courseTitle, sectionTitle, lessonTitle, lessonTitleEn: lesson.titleEn, assignmentPrompt, conspectus, sourcesOnly: !!grounding });
  const slides = await planStoryboard({ language, courseTitle, sectionTitle, lessonTitle, assignment: assignmentPrompt, notes: conspectus, sourcesOnly: !!grounding, fallback });

  const tmpMp4 = path.join(os.tmpdir(), `cdc_lesson_${lesson.id}_${language}_${Date.now()}.mp4`);
  try {
    const durationSeconds = await renderSlidesToMp4(courseTitle, slides, language, tmpMp4);
    const bunnyVideoId = await createBunnyVideo(`${courseTitle} — ${lessonTitle} [${language.toUpperCase()}]`);
    const buffer = await fs.promises.readFile(tmpMp4);
    await uploadBunnyVideoBinary(bunnyVideoId, buffer);

    await recordDefaultLanguage(lesson.id);
    // Re-read: the render took minutes, and the other language's text or video may have been saved meanwhile.
    const fresh = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id }, select: { bunnyVideoId: true, generatedContent: true } });
    const existing = lessonVideoIds(fresh)[language];
    if (options.keepExisting && existing) {
      await deleteBunnyVideo(bunnyVideoId).catch(() => {});
      return { lessonId: lesson.id, bunnyVideoId: existing, durationSeconds, language };
    }
    const next = withGeneratedVideo(fresh, language, bunnyVideoId);
    // Duration, subtitles and the transcript-based notes belong to the default video only: a second-language
    // render must not overwrite the lesson's notes.
    const subtitlesReady = next.becomesDefault && isSubtitlePipelineConfigured();
    await prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        bunnyVideoId: next.bunnyVideoId,
        generatedContent: next.generatedContent as Prisma.InputJsonValue,
        ...(next.becomesDefault
          ? {
              durationSeconds,
              subtitlesStatus: subtitlesReady ? 'PENDING' : null,
              subtitlesError: null,
              conspectusStatus: subtitlesReady ? 'PENDING' : null,
              conspectusError: null,
            }
          : {}),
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
