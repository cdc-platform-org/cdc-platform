/**
 * Personal Mentor (teacher) — the "12 / 30 students" counter of one group, with a thin fill bar; when the group is full it adds the
 * notice that new students cannot join. The numbers come from the server (capacity on the course list / detail), which also enforces
 * the cap (409 GROUP_FULL), so this only displays. Renders nothing for a course with no limit (capacity null).
 */
import { useTranslation } from 'next-i18next';
import { GroupCapacity } from '../../../services/courseMentorService';

export default function GroupCapacityBadge({ capacity, showNotice = true }: { capacity: GroupCapacity | null | undefined; showNotice?: boolean }) {
  const { t } = useTranslation('courseMentor');
  if (!capacity) return null;
  const pct = Math.min(100, Math.round((capacity.used / capacity.max) * 100));
  const nearly = !capacity.full && capacity.used / capacity.max >= 0.9;
  const tone = capacity.full ? 'text-red-600' : nearly ? 'text-amber-600' : 'text-cdc-ink';
  return (
    <span className="block">
      <span className={`font-extrabold ${tone}`}>{t('command.courses.capacity', { used: capacity.used, max: capacity.max })}</span>
      <span className="block mt-1 h-1.5 rounded-full bg-cdc-bg overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={capacity.max} aria-valuenow={capacity.used}>
        <span className={`block h-full ${capacity.full ? 'bg-red-500' : nearly ? 'bg-amber-500' : 'bg-cdc-primary'}`} style={{ width: `${pct}%` }} />
      </span>
      {capacity.full && showNotice && <span role="status" className="block mt-1 text-xs font-semibold text-red-600">{t('command.courses.capacityFull')}</span>}
    </span>
  );
}
