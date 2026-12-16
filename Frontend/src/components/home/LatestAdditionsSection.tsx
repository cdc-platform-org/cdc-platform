import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, Sparkles, Wrench } from 'lucide-react';
import { getSiteContent } from '../../services/siteContentService';
import { courseCardImage } from '../../utils/courseImages';
import { resolveBlogImageUrl } from '../../services/blogService';
import type { ToolCatalogContent, ToolCatalogEntry } from '../../types/siteContent';

interface CourseLike {
  id: string | number;
  slug?: string | null;
  title?: string | null;
  titleKa?: string | null;
  titleEn?: string | null;
  description?: string | null;
  shortDescription?: string | null;
  // Real Course API fields (Prisma Course.thumbnailUrl / coverImageUrl). The old
  // names below are kept only as a fallback for legacy payloads.
  thumbnailUrl?: string | null;
  coverImageUrl?: string | null;
  thumbnailUrlEn?: string | null;
  coverImageUrlEn?: string | null;
  thumbnail?: string | null;
  imageUrl?: string | null;
  coverImage?: string | null;
  price?: number | string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
}

interface LatestAdditionsSectionProps {
  courses: CourseLike[];
  coursesLoading?: boolean;
  contentLang: string;
  darkMode?: boolean;
}

interface ShowcaseCard {
  id: string;
  kind: 'course' | 'tool';
  title: string;
  subtitle: string;
  badge: string;
  image: string | null;
  href: string;
  sortTime: number;
}

const BUILT_IN_TOOL_LINKS: Record<string, string> = {
  'qr-generator': '/tools/qr-generator',
  'media-studio': '/dashboard/tools/audio-studio',
  'educator-hub': '/tools',
  'english-tutor': '/tools',
  'smart-reader': '/tools',
  'enterprise-ai': '/dashboard/tools/chatbot-builder',
};

export default function LatestAdditionsSection({
  courses,
  coursesLoading = false,
  contentLang,
  darkMode = false,
}: LatestAdditionsSectionProps) {
  const isKa = contentLang === 'ka';
  const [tab, setTab] = useState<'all' | 'courses' | 'tools'>('all');
  const [tools, setTools] = useState<ToolCatalogEntry[]>([]);
  const [toolsLoading, setToolsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getSiteContent<ToolCatalogContent>('tool-catalog')
      .then((row) => {
        if (!active) return;
        const list = (row?.content as { tools?: ToolCatalogEntry[] } | undefined)?.tools;
        setTools(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (active) setTools([]);
      })
      .finally(() => {
        if (active) setToolsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const items = useMemo<ShowcaseCard[]>(() => {
    const courseCards: ShowcaseCard[] = (courses || []).map((c, idx) => {
      const title = (isKa ? c.titleKa || c.title : c.titleEn || c.title) || '';
      const subtitle = c.shortDescription || c.description || '';
      const rawImg = courseCardImage(c, isKa ? 'ka' : 'en') || c.thumbnail || c.imageUrl || c.coverImage || null;
      const ts = c.createdAt ? Date.parse(String(c.createdAt)) : c.updatedAt ? Date.parse(String(c.updatedAt)) : 0;
      return {
        id: `course-${c.id}`,
        kind: 'course',
        title,
        subtitle,
        badge: isKa ? 'კურსი' : 'Course',
        image: rawImg ? resolveBlogImageUrl(rawImg) : null,
        href: `/courses/${c.id}`,
        sortTime: Number.isFinite(ts) && ts > 0 ? ts : 1000 - idx,
      };
    });

    const toolCards: ShowcaseCard[] = (tools || [])
      .filter((t) => {
        const st = (t as { status?: string }).status;
        return !st || st === 'ACTIVE';
      })
      .map((t, idx) => {
        const slug = (t as { slug?: string }).slug || `tool-${idx}`;
        const title = (isKa ? t.titleKa || t.titleEn : t.titleEn || t.titleKa) || t.adminLabel || slug;
        const subtitle =
          (isKa ? t.subtitleKa || t.descriptionKa : t.subtitleEn || t.descriptionEn) ||
          t.descriptionKa ||
          t.descriptionEn ||
          '';
        const badge =
          (isKa ? t.badgeKa || t.pricingLabelKa : t.badgeEn || t.pricingLabelEn) ||
          (isKa ? 'AI ხელსაწყო' : 'AI Tool');
        const rawImg = isKa ? t.imageUrl || t.imageUrlEn : t.imageUrlEn || t.imageUrl;
        const href = t.linkUrl || BUILT_IN_TOOL_LINKS[slug] || '/tools';
        return {
          id: `tool-${slug}`,
          kind: 'tool',
          title,
          subtitle,
          badge,
          image: rawImg ? resolveBlogImageUrl(rawImg) : null,
          href,
          sortTime: 2000 + (tools.length - idx),
        };
      });

    if (tab === 'courses') {
      return [...courseCards].sort((a, b) => b.sortTime - a.sortTime).slice(0, 6);
    }
    if (tab === 'tools') {
      return [...toolCards].sort((a, b) => b.sortTime - a.sortTime).slice(0, 6);
    }

    const sortedTools = [...toolCards].sort((a, b) => b.sortTime - a.sortTime).slice(0, 3);
    const sortedCourses = [...courseCards].sort((a, b) => b.sortTime - a.sortTime).slice(0, 3);
    const mixed: ShowcaseCard[] = [];
    const maxLen = Math.max(sortedTools.length, sortedCourses.length);
    for (let i = 0; i < maxLen; i++) {
      if (sortedTools[i]) mixed.push(sortedTools[i]);
      if (sortedCourses[i]) mixed.push(sortedCourses[i]);
    }
    return mixed.slice(0, 6);
  }, [courses, tools, tab, isKa]);

  const loading = coursesLoading && toolsLoading;
  if (!loading && items.length === 0) return null;

  return (
    <section className="py-14 sm:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-2">
              <Sparkles className="w-4 h-4" />
              <span>{isKa ? 'ავტომატურად განახლებადი' : 'Fresh on the platform'}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {isKa ? 'ახალი პლატფორმაზე' : 'New on CDC'}
            </h2>
            <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-300">
              {isKa
                ? 'ბოლოს დამატებული კურსები და AI ხელსაწყოები ერთ სივრცეში.'
                : 'Latest published courses and AI tools in one place.'}
            </p>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 self-start sm:self-auto">
            {(
              [
                { key: 'all', label: isKa ? 'ყველა' : 'All' },
                { key: 'tools', label: isKa ? 'AI ხელსაწყოები' : 'AI Tools' },
                { key: 'courses', label: isKa ? 'კურსები' : 'Courses' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTab(opt.key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  tab === opt.key
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[0, 1, 2].map((n) => (
              <div
                key={n}
                className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={`group flex flex-col rounded-2xl overflow-hidden border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
                  darkMode
                    ? 'bg-slate-900/70 border-slate-800 hover:border-indigo-500/50'
                    : 'bg-white dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-500/50'
                }`}
              >
                <div className="relative h-40 w-full overflow-hidden bg-gradient-to-br from-indigo-600/15 via-purple-600/10 to-sky-500/15">
                  {item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.image}
                      alt={item.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-indigo-500/70">
                      {item.kind === 'tool' ? (
                        <Wrench className="w-10 h-10" />
                      ) : (
                        <BookOpen className="w-10 h-10" />
                      )}
                    </div>
                  )}
                  <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-white/90 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 shadow-sm backdrop-blur">
                    {item.kind === 'tool' ? (
                      <Wrench className="w-3.5 h-3.5 text-indigo-500" />
                    ) : (
                      <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                    )}
                    {item.badge}
                  </span>
                </div>

                <div className="flex flex-col flex-1 p-5">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white line-clamp-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    {item.title}
                  </h3>
                  {item.subtitle && (
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 line-clamp-2 flex-1">
                      {item.subtitle}
                    </p>
                  )}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <span>{isKa ? 'ნახვა' : 'Explore'}</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
