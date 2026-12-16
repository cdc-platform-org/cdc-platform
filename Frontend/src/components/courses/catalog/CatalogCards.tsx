/** Catalog adapters; live trainings and AI teachers retain their own actions. */
import Link from 'next/link';
import CourseCard from '../CourseCard';
import { Calendar, Clock, PlayCircle, Users } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { ComponentType, KeyboardEvent } from 'react';
import { Course } from '../../../types/lms';
import { LiveTraining } from '../../../types/liveTraining';
import { formatPrice } from '../../../utils/coursePricing';
import { courseLanguagesBadge } from '../../../utils/courseLanguage';
import LearningRatingSummary from '../../shared/LearningRatingSummary';
import { formatPlatformDateTime } from '@/src/utils/dateTime';
import { localeImage } from '../../../utils/courseImages';

type T = TFunction<'courses', undefined>;
type Lang = 'ka' | 'en';

const cardClass = 'vip-card h-full p-4 sm:p-5 flex flex-col';
const mediaClass = 'relative block w-full aspect-video overflow-hidden rounded-xl bg-cdc-primary-soft no-underline';
const typeBadge = 'absolute top-3 left-3 text-[11px] font-bold px-2.5 py-1 rounded-lg text-white shadow';

export function CatalogCourseCard(props: { course: Course; lang: Lang; t: T; enrolling: boolean; onEnroll: (c: Course) => void; bestseller?: boolean }) {
  return <CourseCard {...props} />;
}

export function CatalogLiveTrainingCard({ training: tr, lang, t }: { training: LiveTraining; lang: Lang; t: T }) {
  const href = `/live-trainings/${tr.id}`;
  const seatsLabel = tr.seatsRemaining === 1 ? t('liveTrainingSeatsLeft', { count: tr.seatsRemaining }) : t('liveTrainingSeatsLeftPlural', { count: tr.seatsRemaining });
  const price = tr.currentPrice ?? tr.price;
  return (
    <div className={cardClass}>
      <Link href={href} className={mediaClass}>
        {localeImage(tr.thumbnailUrl, tr.thumbnailUrlEn, lang) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={localeImage(tr.thumbnailUrl, tr.thumbnailUrlEn, lang)} alt="" loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center text-cdc-primary-ink">
            <Calendar className="w-10 h-10" aria-hidden="true" />
          </span>
        )}
        <span className={`${typeBadge} bg-rose-600`}>{t('badgeLiveTraining')}</span>
      </Link>

      <div className="mt-4 flex flex-wrap gap-2">
        <span className="cdc-chip">{tr.category}</span>
        <span className="cdc-chip">{courseLanguagesBadge(tr, lang)}</span>
      </div>
      <Link href={href} className="block no-underline text-current mt-3">
        <h3 className="text-lg font-bold text-cdc-ink hover:text-cdc-primary-ink transition-colors">{tr.title}</h3>
        <LearningRatingSummary {...tr} lang={lang} />
      </Link>
      <p className="mt-2 text-sm leading-relaxed text-cdc-muted line-clamp-3">{tr.description}</p>
      <p className="mt-4 flex items-center gap-1.5 text-sm text-cdc-muted">
        <Calendar className="w-4 h-4 text-cdc-primary-ink" aria-hidden="true" />
        {formatPlatformDateTime(tr.scheduledAt, lang)}
      </p>

      <div className="mt-auto pt-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-cdc-muted">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            {tr.isFull ? t('liveTrainingFull') : seatsLabel}
          </span>
          <span className="text-xl font-extrabold text-cdc-ink whitespace-nowrap">
            {tr.saleActive && <s className="text-sm font-normal text-cdc-muted mr-2">{formatPrice(tr.price ?? 0)}</s>}
            {price ? formatPrice(price) : t('priceFree')}
          </span>
        </div>
        <Link href={href} className="vip-btn-primary w-full no-underline">
          {t('viewDetails')}
        </Link>
      </div>
    </div>
  );
}

export function CatalogAiTeacherCard({
  title, desc, badge, imageUrl, icon: Icon, t, onOpen,
}: {
  title: string; desc: string; badge: string; imageUrl: string | null; icon: ComponentType<{ className?: string }>; t: T; onOpen: () => void;
}) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    }
  };
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={onKeyDown} className={`${cardClass} group cursor-pointer`}>
      <div className={mediaClass}>
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center bg-gradient-to-br from-violet-700 via-indigo-700 to-cyan-700">
            <Icon className="w-10 h-10 text-white" />
          </span>
        )}
        <span className={`${typeBadge} bg-cdc-accent`}>{t('tabAiTeachers')}</span>
      </div>
      <h3 className="mt-4 text-lg font-bold text-cdc-ink group-hover:text-cdc-primary-ink transition-colors">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-cdc-muted line-clamp-3">{desc}</p>
      <div className="mt-auto pt-5">
        <p className="mb-3 text-sm font-extrabold leading-snug text-cdc-ink">{badge}</p>
        <span className="vip-btn-primary w-full">{t('aiTeachersLaunchCta')}</span>
      </div>
    </div>
  );
}
