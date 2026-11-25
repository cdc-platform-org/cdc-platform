/**
 * @fileoverview Live classroom screens and recordings.
 * - Students share their screen; a 640x360 snapshot is sent every 3 seconds
 *   (Backend keeps the latest one per student in the database).
 * - The trainer sees every shared screen in a gallery grid, can open any one
 *   full size, record the session, and the recording is emailed to students.
 * Copy: public/locales/<lang>/classroom.json.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { MonitorUp, MonitorOff, Video, Square, MailCheck, Maximize2, X, Users, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  pushStudentScreenFrame,
  stopStudentScreenShare,
  fetchClassroomState,
  saveRecordingAndNotifyStudents,
  StudentScreenFrame,
  ClassroomRecordingRecord,
} from '../../services/liveClassroomService';

interface LiveClassroomGridProps {
  trainingId: string;
  studentName?: string;
}

type Banner = { tone: 'ok' | 'error'; text: string } | null;

export default function LiveClassroomGrid({ trainingId, studentName }: LiveClassroomGridProps) {
  const { t, i18n } = useTranslation('classroom');
  const [sharing, setSharing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [screens, setScreens] = useState<StudentScreenFrame[]>([]);
  const [recordings, setRecordings] = useState<ClassroomRecordingRecord[]>([]);
  const [focusedScreen, setFocusedScreen] = useState<StudentScreenFrame | null>(null);
  const [banner, setBanner] = useState<Banner>(null);

  const shareStreamRef = useRef<MediaStream | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Poll shared screens and recordings every 3 seconds.
  useEffect(() => {
    if (!trainingId) return;
    let mounted = true;
    const load = async () => {
      try {
        const state = await fetchClassroomState(trainingId);
        if (!mounted) return;
        setScreens(state.screens);
        setRecordings(state.recordings);
        setCanManage(state.canManage);
        setFocusedScreen((current) => current ? state.screens.find((s) => s.userId === current.userId) ?? current : current);
      } catch { /* the next poll retries */ }
    };
    void load();
    const interval = window.setInterval(load, 3000);
    return () => {
      mounted = false;
      window.clearInterval(interval);
    };
  }, [trainingId]);

  const stopScreenSharing = async () => {
    if (shareTimerRef.current) {
      window.clearInterval(shareTimerRef.current);
      shareTimerRef.current = null;
    }
    shareStreamRef.current?.getTracks().forEach((track) => track.stop());
    shareStreamRef.current = null;
    setSharing(false);
    try { await stopStudentScreenShare(trainingId); } catch { /* snapshot expires on its own */ }
  };

  const startScreenSharing = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      shareStreamRef.current = stream;
      setSharing(true);

      const videoEl = document.createElement('video');
      videoEl.srcObject = stream;
      videoEl.muted = true;
      await videoEl.play();

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');

      const captureAndPush = async () => {
        if (!ctx || videoEl.readyState < 2) return;
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        try {
          await pushStudentScreenFrame(trainingId, { imageDataUrl: canvas.toDataURL('image/jpeg', 0.65), studentName, activeTool: 'Live Workspace' });
        } catch { /* one missed snapshot is fine */ }
      };

      await captureAndPush();
      shareTimerRef.current = window.setInterval(captureAndPush, 3000);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => { void stopScreenSharing(); });
    } catch {
      setBanner({ tone: 'error', text: t('shareDenied') });
    }
  };

  const startMeetingRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => { if (e.data.size > 0) recordedChunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        setUploading(true);
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        try {
          const saved = await saveRecordingAndNotifyStudents(trainingId, blob);
          setRecordings((prev) => [saved, ...prev]);
          setBanner({ tone: 'ok', text: t('recordSaved', { count: saved.emailedToCount }) });
        } catch {
          setBanner({ tone: 'error', text: t('recordFailed') });
        } finally {
          setUploading(false);
        }
      };
      recorder.start();
      setRecording(true);
    } catch {
      setBanner({ tone: 'error', text: t('recordStartFailed') });
    }
  };

  useEffect(() => () => {
    if (shareTimerRef.current) window.clearInterval(shareTimerRef.current);
    shareStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const btn = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white border-none disabled:opacity-60';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
            <Users className="h-3.5 w-3.5" aria-hidden />
            {t('liveScreens', { count: screens.length })}
          </span>
          <span className="text-xs text-slate-400">{canManage ? t('trainerView') : t('studentView')}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!sharing ? (
            <button type="button" onClick={() => void startScreenSharing()} className={`${btn} bg-cyan-600 hover:bg-cyan-500`}>
              <MonitorUp className="h-4 w-4" aria-hidden />{t('shareScreen')}
            </button>
          ) : (
            <button type="button" onClick={() => void stopScreenSharing()} className={`${btn} bg-rose-600 hover:bg-rose-500`}>
              <MonitorOff className="h-4 w-4" aria-hidden />{t('stopSharing')}
            </button>
          )}
          {canManage && (!recording ? (
            <button type="button" onClick={() => void startMeetingRecording()} disabled={uploading} className={`${btn} bg-purple-600 hover:bg-purple-500`}>
              <Video className="h-4 w-4" aria-hidden />{uploading ? t('uploading') : t('record')}
            </button>
          ) : (
            <button type="button" onClick={() => recorderRef.current?.stop()} className={`${btn} animate-pulse bg-amber-600 hover:bg-amber-500`}>
              <Square className="h-4 w-4" aria-hidden />{t('stopRecord')}
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${banner.tone === 'ok' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/40 bg-rose-500/10 text-rose-200'}`}>
          <span className="flex items-center gap-2">
            {banner.tone === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} aria-label={t('close')} className="border-none bg-transparent text-current">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {screens.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center text-xs text-slate-400">
            {t('noScreens')}
          </div>
        ) : screens.map((scr) => (
          <button
            key={scr.userId}
            type="button"
            onClick={() => setFocusedScreen(scr)}
            className="group relative min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-0 text-left transition-all hover:border-cyan-500/50"
          >
            <img src={scr.imageDataUrl} alt={scr.studentName} className="aspect-video w-full bg-black object-cover" />
            <div className="flex items-center justify-between gap-2 bg-slate-950/90 p-3 text-xs">
              <div className="min-w-0">
                <p className="truncate font-bold text-white">{scr.studentName}</p>
                {canManage && <p className="truncate text-[11px] text-slate-400">{scr.studentEmail}</p>}
              </div>
              <Maximize2 className="h-4 w-4 shrink-0 text-cyan-400 opacity-75 group-hover:opacity-100" aria-hidden />
            </div>
          </button>
        ))}
      </div>

      {recordings.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-cyan-400">
            <MailCheck className="h-4 w-4" aria-hidden />{t('recordings')}
          </h3>
          <div className="space-y-2">
            {recordings.map((rec) => (
              <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">{rec.title}</p>
                  <p className="text-[11px] text-slate-400">
                    {new Date(rec.createdAt).toLocaleString(i18n.language)} · {t('emailedTo', { count: rec.emailedToCount })}
                  </p>
                </div>
                <a href={rec.recordingUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-cyan-500/40 bg-cyan-600/20 px-3 py-1 font-bold text-cyan-300 hover:bg-cyan-600/30">
                  {t('watch')}
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {focusedScreen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setFocusedScreen(null)} role="dialog" aria-modal="true" aria-label={focusedScreen.studentName}>
          <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-cyan-500/40 bg-slate-950" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs">
              <span className="truncate font-bold text-white">{focusedScreen.studentName}</span>
              <button type="button" onClick={() => setFocusedScreen(null)} aria-label={t('close')} className="border-none bg-transparent text-slate-300 hover:text-white">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <img src={focusedScreen.imageDataUrl} alt={focusedScreen.studentName} className="max-h-[80vh] w-full bg-black object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
