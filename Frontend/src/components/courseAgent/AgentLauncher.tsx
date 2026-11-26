/**
 * AI-led course: always-visible floating button that opens the AI teacher workspace
 * (lessons chat, Pitch Studio, Investor Q&A). Shown on the course player for courses that have an agent.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Bot } from 'lucide-react';

export default function AgentLauncher({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseAgent');
  return (
    <Link
      href={`/courses/${courseId}/ai-teacher`}
      aria-label={t('status.open')}
      className="fixed bottom-[calc(1.5rem+var(--tabbar-h,0px))] sm:bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-cyan-500 to-purple-600 px-5 py-3.5 text-sm font-bold text-white no-underline shadow-lg shadow-cyan-500/30 hover:-translate-y-0.5 transition-all"
    >
      <Bot className="h-5 w-5" aria-hidden />
      <span>{t('status.open')}</span>
    </Link>
  );
}
