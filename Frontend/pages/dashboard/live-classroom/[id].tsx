/**
 * @fileoverview Live classroom: the room students and the trainer keep open
 * during a session. Join-call button (time-gated for students), shared
 * student screens, session recording, class chat, the practice studio, and
 * automatic attendance (presence heartbeat while the page is open).
 * Copy: public/locales/<lang>/classroom.json (9 languages).
 */

import { useEffect, useState } from 'react';
import Head from 'next/head';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { ArrowLeft, CalendarCheck, Palette, Video } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import SiteHeader from '../../../src/components/layout/SiteHeader';
import SiteFooter from '../../../src/components/layout/SiteFooter';
import LiveClassroomGrid from '../../../src/components/live/LiveClassroomGrid';
import ClassroomChat from '../../../src/components/live/ClassroomChat';
import ToolUsageRules from '../../../src/components/tools/ToolUsageRules';
import { useAuth } from '../../../src/context/AuthContext';
import { ClassroomInfo, fetchClassroomInfo, sendClassroomPresence } from '../../../src/services/liveClassroomService';

const DesignStudio2in1 = dynamic(() => import('../../../src/components/courses/DesignStudio2in1'), { ssr: false });

function usePresenceHeartbeat(trainingId: string, info: ClassroomInfo | null) {
  const enabled = !!info && !info.canManage;
  const seconds = info?.presenceHeartbeatSeconds ?? 60;
  useEffect(() => {
    if (!enabled) return;
    const beat = () => { void sendClassroomPresence(trainingId).catch(() => undefined); };
    beat();
    const timer = window.setInterval(beat, Math.max(30, seconds) * 1000);
    return () => window.clearInterval(timer);
  }, [trainingId, enabled, seconds]);
}

function ClassroomRoom({ trainingId }: { trainingId: string }) {
  const { t, i18n } = useTranslation('classroom');
  const { user } = useAuth();
  const [info, setInfo] = useState<ClassroomInfo | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'failed'>('loading');
  const [showStudio, setShowStudio] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const data = await fetchClassroomInfo(trainingId);
        if (!active) return;
        setInfo(data);
        setState('ready');
      } catch (error) {
        if (!active) return;
        const status = (error as { response?: { status?: number } })?.response?.status;
        setState((current) => current === 'ready' ? current : status === 403 || status === 404 ? 'forbidden' : 'failed');
      }
    };
    void load();
    // The join link opens 2h before the start: re-check every 5 minutes.
    const timer = window.setInterval(() => void load(), 5 * 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [trainingId]);

  usePresenceHeartbeat(trainingId, info);

  if (state === 'loading') return <p role="status" className="text-sm text-slate-400">{t('loading')}</p>;
  if (state === 'forbidden') return <p role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 text-sm text-amber-200">{t('notEnrolled')}</p>;
  if (state === 'failed' || !info) return <p role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-200">{t('loadError')}</p>;

  const title = i18n.language !== 'ka' && info.titleEn ? info.titleEn : info.title;
  const backHref = info.isAssignedTrainer ? `/dashboard/trainer/${info.id}` : '/dashboard/live-trainings';

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={backHref} className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{t('back')}</Link>
          <p className="mt-2 text-[11px] font-black uppercase tracking-widest text-cyan-400">{t('eyebrow')}</p>
          <h1 className="mt-0.5 break-words text-2xl font-black">{title}</h1>
          <p className="mt-1 text-xs text-slate-400">{new Date(info.startDate ?? info.scheduledAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {info.meetingUrl ? (
            <a href={info.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-2 text-sm font-bold text-white no-underline">
              <Video className="h-4 w-4" aria-hidden />{t('joinCall')}
            </a>
          ) : (
            <p className="max-w-xs self-center text-xs text-slate-400">{info.hasMeetingUrl ? t('callNotOpen') : t('noCallLink')}</p>
          )}
          <button type="button" onClick={() => setShowStudio((v) => !v)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-bold text-cyan-300 hover:bg-cyan-500/20">
            <Palette className="h-4 w-4" aria-hidden />{showStudio ? t('hideStudio') : t('openStudio')}
          </button>
        </div>
      </div>

      {!info.canManage && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden />{t('attendanceOn')}
        </p>
      )}

      <ToolUsageRules toolKey="trainer-live-classroom" variant="compact" dark />

      <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <LiveClassroomGrid trainingId={trainingId} studentName={user?.name} />
        </div>
        <ClassroomChat trainingId={trainingId} canManage={info.canManage} currentUserId={user?.id} />
      </div>

      {showStudio && (
        <div className="pt-2">
          <DesignStudio2in1 lang={i18n.language} />
        </div>
      )}
    </>
  );
}

export default function LiveClassroomRoomPage({ id }: { id: string }) {
  const { t } = useTranslation('classroom');
  return (
    <ProtectedRoute>
      <Head>
        <title>{`${t('pageTitle')} | CDC`}</title>
      </Head>
      <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
        <SiteHeader />
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-8 sm:px-6">
          {id && <ClassroomRoom trainingId={id} />}
        </main>
        <SiteFooter />
      </div>
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale, params }) => ({
  props: { id: String(params?.id ?? ''), ...(await serverSideTranslations(locale ?? 'ka', ['common', 'classroom'])) },
});
