import { useState } from 'react';
import { generateCourseVideos } from '../../../services/courseService';
/**
 * Admin course form pieces that tell the two course formats apart: the "live training / workshop" vs
 * "individual AI-agent course" switch, and the settings that only an AI-agent course has (link to its AI course
 * agent, the Focus Guard / anti-cheat toggle and its warning limit). The live-workshop fields stay in CourseForm.tsx.
 */
import Link from 'next/link';
import { Bot, ShieldCheck, Users } from 'lucide-react';
import { CourseDeliveryMode } from '../../../types/lms';
import { at } from '../../../i18n/admin';
import { inputClass } from './courseAdminShared';

export function DeliveryModeSwitch({ value, onChange }: { value: CourseDeliveryMode; onChange: (mode: CourseDeliveryMode) => void }) {
  const options: Array<{ mode: CourseDeliveryMode; icon: typeof Users; label: string; hint: string }> = [
    { mode: 'LIVE_WORKSHOP', icon: Users, label: at("Live training / workshop"), hint: at("A cohort with a trainer and limited seats.") },
    { mode: 'AI_AGENT_COURSE', icon: Bot, label: at("Individual AI-agent course"), hint: at("Self-paced learning with the AI teacher; seats are unlimited.") },
  ];
  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">{at("Course format")}</legend>
      <div role="radiogroup" className="grid sm:grid-cols-2 gap-3">
        {options.map(({ mode, icon: Icon, label, hint }) => {
          const on = value === mode;
          return (
            <label
              key={mode}
              className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${on ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-gray-300 dark:border-slate-700 hover:border-indigo-300'}`}
            >
              <input type="radio" name="course-delivery-mode" checked={on} onChange={() => onChange(mode)} className="mt-1" />
              <span>
                <span className={`flex items-center gap-1.5 text-sm font-semibold ${on ? 'text-indigo-900 dark:text-indigo-200' : 'text-gray-800 dark:text-slate-200'}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" /> {label}
                </span>
                <span className="block text-xs text-gray-500 dark:text-slate-400 mt-0.5">{hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function AiAgentCourseSettings({
  courseId,
  proctoringEnabled,
  maxWarnings,
  onChange,
}: {
  courseId: string | null;
  proctoringEnabled: boolean;
  maxWarnings: number;
  onChange: (next: { proctoringEnabled: boolean; proctoringMaxWarnings: number }) => void;
}) {
  const [generatingVideos, setGeneratingVideos] = useState(false);

  const handleGenerateCourseVideos = async () => {
    if (!courseId || generatingVideos) return;
    setGeneratingVideos(true);
    try {
      const res = await generateCourseVideos(courseId, false);
      alert(res.message);
    } catch (err: any) {
      alert(err?.response?.data?.message || at("Failed to start AI video generation."));
    } finally {
      setGeneratingVideos(false);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-semibold text-gray-800 dark:text-slate-200 flex-1 min-w-[12rem]">{at("AI-agent course settings")}</p>
        {courseId ? (
          <Link
            href={`/admin/course-agent/${courseId}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 rounded-lg no-underline"
          >
            <Bot className="w-4 h-4" aria-hidden="true" /> {at("Open the AI course agent")}
          </Link>
        ) : (
          <p className="text-xs text-gray-500 dark:text-slate-400">{at("Save the course first, then you can open its AI course agent.")}</p>
        )}
      </div>

      <div>
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={proctoringEnabled}
            onChange={(e) => onChange({ proctoringEnabled: e.target.checked, proctoringMaxWarnings: maxWarnings })}
            className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
          />
          <ShieldCheck className="w-4 h-4 text-indigo-600" aria-hidden="true" />
          {at("Academic integrity protection (Anti-Cheat / Focus Guard)")}
        </label>
        <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 ml-6">
          {at("Watches lessons and the exam in the browser (tab switches, screenshot keys, copy / paste) and logs violations. No camera and no AI cost.")}
        </p>
        {proctoringEnabled && (
          <div className="mt-3 ml-6 max-w-xs">
            <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">{at("Maximum warnings")}</label>
            <input
              type="number"
              min={1}
              max={10}
              step={1}
              value={maxWarnings}
              onChange={(e) => onChange({ proctoringEnabled, proctoringMaxWarnings: Math.min(10, Math.max(1, Math.round(Number(e.target.value)) || 1)) })}
              className={inputClass}
            />
            <p className="text-xs text-gray-400 dark:text-slate-500 mt-1 w-[28rem] max-w-[80vw]">{at("After this many warnings the lesson is paused and flagged for review.")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

