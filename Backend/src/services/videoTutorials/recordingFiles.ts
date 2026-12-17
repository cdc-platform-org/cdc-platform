// Checks and stores one screen recording (MP4 + optional .srt and cover) as a tutorial language result. Shared by the admin's
// manual upload (routes/admin/adminVideoTutorials.ts, POST /items/:key/recording) and the recorder job's upload
// (routes/tutorialRecorderWorker.ts). Everything is judged from the bytes, never from the names or types the client sends.
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { uploadImage } from '../integrations/imageStorage';
import { sniffImageMime, sniffVideoMime } from '../storage/mediaSniff';
import { probeDurationSeconds } from '../learning/lessonVideoRender';
import type { TutorialLanguage } from './plan';
import type { LanguageResult } from './jobs';

export const RECORDING_MAX_MB = 100;
export const recordingUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: RECORDING_MAX_MB * 1024 * 1024, files: 3, fields: 4 } })
  .fields([{ name: 'video', maxCount: 1 }, { name: 'srt', maxCount: 1 }, { name: 'cover', maxCount: 1 }]);

type Files = Record<string, Express.Multer.File[]> | undefined;
export type StoredRecording = { ok: true; result: LanguageResult } | { ok: false; message: string };

export async function storeRecording(files: Files, language: TutorialLanguage): Promise<StoredRecording> {
  const video = files?.video?.[0];
  if (!video || sniffVideoMime(video.buffer) !== 'video/mp4') return { ok: false, message: 'The video must be an MP4 file.' };
  const srtFile = files?.srt?.[0];
  const srt = srtFile ? srtFile.buffer.toString('utf8') : '';
  if (srtFile && (srt.length > 200_000 || !srt.includes('-->'))) return { ok: false, message: 'The subtitle file is not a valid .srt.' };
  const coverFile = files?.cover?.[0];
  const coverMime = coverFile ? sniffImageMime(coverFile.buffer) : null;
  if (coverFile && (!coverMime || coverFile.size > 5 * 1024 * 1024)) return { ok: false, message: 'The cover must be a PNG, JPEG or WebP image up to 5 MB.' };

  const tmp = path.join(os.tmpdir(), `cdc-recording-${crypto.randomUUID()}.mp4`);
  let seconds = 0;
  try {
    await fs.promises.writeFile(tmp, video.buffer);
    seconds = Math.round(await probeDurationSeconds(tmp));
  } catch {
    return { ok: false, message: 'The MP4 could not be read.' };
  } finally {
    await fs.promises.rm(tmp, { force: true });
  }
  if (seconds < 3 || seconds > 600) return { ok: false, message: 'The video must be between 3 seconds and 10 minutes long.' };

  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const mp4Url = await uploadImage({ buffer: video.buffer, mimetype: 'video/mp4', folderName: 'video-tutorials', filename: `tutorial-${language}-${stamp}.mp4` });
  const coverUrl = coverFile && coverMime
    ? await uploadImage({ buffer: coverFile.buffer, mimetype: coverMime, folderName: 'video-tutorials', filename: `cover-${language}-${stamp}.${coverMime.split('/')[1]}` })
    : undefined;
  return { ok: true, result: { mp4Url, coverUrl, srt, seconds, renderedAt: new Date().toISOString(), source: 'screen-recording' } };
}
