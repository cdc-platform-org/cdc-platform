/**
 * Optional mentor CV inputs of the admin course form (live workshops only): an external CV / portfolio link and an
 * experience summary in Georgian and English. What the public button does with them: utils/courseMentorCv.ts.
 */
import RichTextEditor from '../../shared/RichTextEditor';
import { at } from '../../../i18n/admin';
import { inputClass } from './courseAdminShared';

export interface MentorCvValues { mentorCvUrl: string; mentorExperience: string; mentorExperienceEn: string }

const labelClass = 'block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5';

export default function MentorCvFields({ value, onChange }: { value: MentorCvValues; onChange: (next: Partial<MentorCvValues>) => void }) {
  return (
    <fieldset className="min-w-0 rounded-xl border border-gray-200 dark:border-slate-800 p-4 space-y-4">
      <legend className="px-1 text-sm font-semibold text-gray-800 dark:text-slate-200">
        {at("Mentor CV / experience")}{" "}<span className="text-gray-400 font-normal">{at("(optional)")}</span>
      </legend>
      <p id="mentor-cv-hint" className="text-xs text-gray-500 dark:text-slate-400">
        {at("Students see a \"CV / Experience\" button on the mentor card. The summary opens in a window; a link alone opens in a new tab. The button needs a Mentor Name, and it is hidden while these fields are empty.")}
      </p>
      <div>
        <label htmlFor="mentor-cv-url" className={labelClass}>{at("CV link (URL)")}</label>
        <input
          id="mentor-cv-url"
          type="url"
          maxLength={2000}
          value={value.mentorCvUrl}
          onChange={(e) => onChange({ mentorCvUrl: e.target.value })}
          placeholder="https://www.linkedin.com/in/..."
          aria-describedby="mentor-cv-hint"
          className={inputClass}
        />
      </div>
      <div className="grid md:grid-cols-2 gap-5">
        <div className="min-w-0">
          <span className={labelClass}>{at("Experience summary")}</span>
          <RichTextEditor rows={4} value={value.mentorExperience} onChange={(mentorExperience) => onChange({ mentorExperience })} />
        </div>
        <div className="min-w-0">
          <span className={labelClass}>{at("Experience summary (English)")}</span>
          <RichTextEditor rows={4} value={value.mentorExperienceEn} onChange={(mentorExperienceEn) => onChange({ mentorExperienceEn })} />
        </div>
      </div>
    </fieldset>
  );
}
