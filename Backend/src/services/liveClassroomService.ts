/**
 * @fileoverview Live Interactive Classroom & Multi-Screen Monitoring Service.
 * Manages real-time student screen-share frames for the trainer's gallery grid,
 * stores completed session recordings, and dispatches automatic recording emails
 * to all enrolled students upon session completion.
 */

import { Resend } from 'resend';
import { randomUUID } from 'crypto';
import { uploadPrivateBlob, getSignedBlobUrl } from './integrations/privateBlobStorage';
import { prisma } from '../lib/prisma';
import { RESEND_API_KEY, EMAIL_FROM } from '../utils/env';

export interface StudentScreenFrame {
  userId: string;
  studentName: string;
  studentEmail: string;
  imageDataUrl: string;
  activeTool?: string;
  updatedAt: number;
}

export interface ClassroomRecordingRecord {
  id: string;
  trainingId: string;
  title: string;
  recordingUrl: string;
  recordedBy: string;
  createdAt: string;
  emailedToCount: number;
}

// Snapshots older than this are treated as "stopped sharing".
const SCREEN_LIVE_WINDOW_MS = 30_000;
// Largest accepted snapshot (the client sends a ~640x360 JPEG, ~40KB).
export const MAX_SCREEN_FRAME_CHARS = 600_000;
let lastScreenSweep = 0;

// Stored in the UNLOGGED live_classroom_screen_frames table (see its schema
// comment), so every app instance sees the same screens and a restart keeps
// them.
export async function upsertStudentScreenFrame(
  trainingId: string,
  frame: Omit<StudentScreenFrame, 'updatedAt'>
): Promise<StudentScreenFrame> {
  const updatedAt = new Date();
  const data = { studentName: frame.studentName.slice(0, 120), studentEmail: frame.studentEmail, imageDataUrl: frame.imageDataUrl, activeTool: frame.activeTool?.slice(0, 80) ?? null, updatedAt };
  await prisma.liveClassroomScreenFrame.upsert({
    where: { trainingId_userId: { trainingId, userId: frame.userId } },
    create: { trainingId, userId: frame.userId, ...data },
    update: data,
  });
  // Opportunistic sweep of long-dead snapshots, at most once a minute.
  if (updatedAt.getTime() - lastScreenSweep > 60_000) {
    lastScreenSweep = updatedAt.getTime();
    prisma.liveClassroomScreenFrame.deleteMany({ where: { updatedAt: { lt: new Date(updatedAt.getTime() - 10 * 60_000) } } }).catch(() => undefined);
  }
  return { ...frame, updatedAt: updatedAt.getTime() };
}

export async function removeStudentScreenFrame(trainingId: string, userId: string): Promise<void> {
  await prisma.liveClassroomScreenFrame.deleteMany({ where: { trainingId, userId } });
}

export async function getActiveClassroomScreens(trainingId: string): Promise<StudentScreenFrame[]> {
  const rows = await prisma.liveClassroomScreenFrame.findMany({
    where: { trainingId, updatedAt: { gte: new Date(Date.now() - SCREEN_LIVE_WINDOW_MS) } },
    orderBy: { studentName: 'asc' },
  });
  return rows.map((row) => ({
    userId: row.userId, studentName: row.studentName, studentEmail: row.studentEmail,
    imageDataUrl: row.imageDataUrl, activeTool: row.activeTool ?? undefined, updatedAt: row.updatedAt.getTime(),
  }));
}

// ============================================================
// CHAT
// ============================================================
export const MAX_CHAT_MESSAGE_LENGTH = 1000;

export interface ClassroomChatMessage {
  id: string;
  userId: string;
  authorName: string;
  isTrainer: boolean;
  body: string;
  createdAt: string;
}

async function trainerUserIds(trainingId: string): Promise<Set<string>> {
  const assignments = await prisma.liveTrainingTrainerAssignment.findMany({
    where: { liveTrainingId: trainingId }, select: { trainerProfile: { select: { userId: true } } },
  });
  return new Set(assignments.map((a) => a.trainerProfile.userId));
}

export async function listClassroomMessages(trainingId: string, after?: Date): Promise<ClassroomChatMessage[]> {
  const rows = await prisma.liveClassroomMessage.findMany({
    where: { trainingId, deletedAt: null, ...(after ? { createdAt: { gt: after } } : {}) },
    include: { user: { select: { name: true } } },
    // Newest 100, returned oldest-first for display.
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const trainers = await trainerUserIds(trainingId);
  return rows.reverse().map((row) => ({
    id: row.id, userId: row.userId, authorName: row.user.name, isTrainer: trainers.has(row.userId),
    body: row.body, createdAt: row.createdAt.toISOString(),
  }));
}

export class ClassroomChatError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export async function postClassroomMessage(trainingId: string, userId: string, rawBody: string): Promise<ClassroomChatMessage> {
  const body = rawBody.trim();
  if (!body) throw new ClassroomChatError(400, 'EMPTY', 'Message is empty.');
  if (body.length > MAX_CHAT_MESSAGE_LENGTH) throw new ClassroomChatError(400, 'TOO_LONG', `Messages are limited to ${MAX_CHAT_MESSAGE_LENGTH} characters.`);
  // Simple flood guard: one message per second per person.
  const last = await prisma.liveClassroomMessage.findFirst({ where: { trainingId, userId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (last && Date.now() - last.createdAt.getTime() < 1000) throw new ClassroomChatError(429, 'TOO_FAST', 'Please wait a moment before sending another message.');
  const row = await prisma.liveClassroomMessage.create({ data: { trainingId, userId, body }, include: { user: { select: { name: true } } } });
  const trainers = await trainerUserIds(trainingId);
  return { id: row.id, userId, authorName: row.user.name, isTrainer: trainers.has(userId), body: row.body, createdAt: row.createdAt.toISOString() };
}

export async function hideClassroomMessage(trainingId: string, messageId: string): Promise<boolean> {
  const result = await prisma.liveClassroomMessage.updateMany({ where: { id: messageId, trainingId, deletedAt: null }, data: { deletedAt: new Date() } });
  return result.count > 0;
}

// ============================================================
// AUTOMATIC ATTENDANCE — the classroom page sends a heartbeat every 60s
// while it is open. Time between two heartbeats counts as present when the
// gap is within the grace window (a sleeping laptop or closed tab is not
// counted).
// ============================================================
export const PRESENCE_HEARTBEAT_SECONDS = 60;
const PRESENCE_GRACE_MS = 3 * PRESENCE_HEARTBEAT_SECONDS * 1000;
const ATTENDANCE_TIME_ZONE = 'Asia/Tbilisi';

/** Calendar day in Tbilisi as a UTC-midnight Date (Prisma @db.Date). */
export function attendanceDay(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: ATTENDANCE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(`${ymd}T00:00:00.000Z`);
}

export async function recordClassroomPresence(trainingId: string, userId: string, now = new Date()) {
  const sessionDate = attendanceDay(now);
  const existing = await prisma.liveClassroomAttendance.findUnique({ where: { trainingId_userId_sessionDate: { trainingId, userId, sessionDate } } });
  if (!existing) {
    return prisma.liveClassroomAttendance.create({ data: { trainingId, userId, sessionDate, firstSeenAt: now, lastSeenAt: now } })
      .catch(async (err: any) => {
        if (err?.code !== 'P2002') throw err;
        return prisma.liveClassroomAttendance.findUniqueOrThrow({ where: { trainingId_userId_sessionDate: { trainingId, userId, sessionDate } } });
      });
  }
  const gap = now.getTime() - existing.lastSeenAt.getTime();
  // Under a minute since the last beat: nothing to add yet (keeps duplicate
  // tabs from double counting).
  if (gap < 50_000) return existing;
  const addMinutes = gap <= PRESENCE_GRACE_MS ? Math.round(gap / 60_000) : 0;
  return prisma.liveClassroomAttendance.update({
    where: { id: existing.id },
    data: { lastSeenAt: now, minutesPresent: { increment: addMinutes }, present: true },
  });
}

export async function finalizeRecordingAndNotifyStudents(params: {
  trainingId: string;
  recordingUrl: string;
  recordedBy: string;
}): Promise<ClassroomRecordingRecord> {
  const { trainingId, recordingUrl, recordedBy } = params;

  const training = await prisma.liveTraining.findUnique({
    where: { id: trainingId },
    include: {
      enrollments: {
        where: { status: { in: ['ACTIVE', 'COMPLETED'] } },
        include: { user: { select: { email: true, name: true } } },
      },
    },
  });

  if (!training) throw new Error('Training not found.');
  if (!recordingUrl.startsWith('cdcblob://classroom-recordings/')) {
    const url = new URL(recordingUrl);
    if (url.protocol !== 'https:') throw new Error('A persistent HTTPS recording URL is required.');
  }
  const title = training.title;
  const recipients = [...new Set(training.enrollments.map((e) => e.user.email).filter(Boolean))];
  // Persist before email: notification failure must never lose the recording.
  const record = await prisma.liveClassroomRecording.create({
    data: { trainingId, title, recordingUrl, recordedBy },
  });
  const classroomUrl = `${(process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/$/, '')}/dashboard/live-classroom/${encodeURIComponent(trainingId)}`;
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  let emailedToCount = 0;
  if (recipients.length && RESEND_API_KEY) {
    const resend = new Resend(RESEND_API_KEY);
    // Resend limits the combined to/cc/bcc list to 50 recipients.
    for (let i = 0; i < recipients.length; i += 49) {
      const batch = recipients.slice(i, i + 49);
      try {
        const result = await resend.emails.send({
          from: EMAIL_FROM,
          to: EMAIL_FROM.match(/<([^>]+)>/)?.[1] || EMAIL_FROM,
          bcc: batch,
          subject: `🎥 შეხვედრის ჩანაწერი: ${title}`,
          html: `<h2>შეხვედრის ჩანაწერი მზად არის</h2><p>${escapeHtml(title)}</p><p><a href="${escapeHtml(classroomUrl)}">ჩანაწერის ნახვა / View recording</a></p>`,
        });
        if (result.error || !result.data?.id) {
          console.error('[live-classroom] Recording email rejected:', result.error?.name || 'No message ID');
        } else {
          emailedToCount += batch.length;
        }
      } catch (error) {
        console.error('[live-classroom] Recording email failed:', error instanceof Error ? error.message : 'Unknown error');
      }
    }
  }
  await prisma.liveClassroomRecording.update({ where: { id: record.id }, data: { emailedToCount } });
  return {
    ...record, emailedToCount, createdAt: record.createdAt.toISOString(),
    recordingUrl: await resolveRecordingUrl(recordingUrl),
  };
}

export async function uploadClassroomRecording(trainingId: string, buffer: Buffer, contentType: string): Promise<string> {
  const key = `classroom-recordings/${trainingId.replace(/[^a-zA-Z0-9-]/g, '-')}/${randomUUID()}.webm`;
  await uploadPrivateBlob(key, buffer, contentType);
  return `cdcblob://${key}`;
}

async function resolveRecordingUrl(url: string): Promise<string> {
  return url.startsWith('cdcblob://classroom-recordings/') ? getSignedBlobUrl(url.slice('cdcblob://'.length), 15) : url;
}

export async function getClassroomRecordings(trainingId: string): Promise<ClassroomRecordingRecord[]> {
  const records = await prisma.liveClassroomRecording.findMany({ where: { trainingId }, orderBy: { createdAt: 'desc' } });
  return Promise.all(records.map(async (record) => ({
    ...record, createdAt: record.createdAt.toISOString(), recordingUrl: await resolveRecordingUrl(record.recordingUrl),
  })));
}
