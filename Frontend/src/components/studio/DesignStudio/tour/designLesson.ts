/**
 * Link between personal-course lessons and the Design Studio guided tour.
 *   - designStudioModeFor(): is this lesson about graphic design (Photoshop,
 *     Illustrator, logo, vector…) and which studio mode fits it.
 *   - studioTourHref() + rememberStudioTask(): the lesson's practice task is
 *     handed over in localStorage (not the URL, so long or personal text never
 *     lands in links or server logs); readStudioTask() takes it once.
 * Used by personalCourses/LessonView.tsx and pages/dashboard/tools/design-studio.tsx.
 */
import type { StudioMode } from '../editorBridge';

const VECTOR = /illustrator|inkscape|vector|logo|svg|ილუსტრატორ|ვექტორ|ლოგო|логотип|вектор|vektör|vektor|logotip|լոգո|վեկտոր/i;
const PHOTO = /photoshop|gimp|raster|retouch|photo edit|ფოტოშოპ|რასტრ|რეტუშ|ფოტოს დამუშავ|фотошоп|ретуш|rötuş|ֆոտոշոփ/i;
const GRAPHIC = /graphic design|grafikdesign|diseño gráfico|design graphique|grafik tasarım|qrafik dizayn|графічн|графическ|გრაფიკულ|գրաֆիկական/i;

/** Studio mode for a lesson about graphic design, or null for any other lesson. */
export function designStudioModeFor(texts: Array<string | null | undefined>): StudioMode | null {
  // The practice task is checked first: it says what the learner will actually make.
  for (const text of texts) {
    if (!text) continue;
    if (VECTOR.test(text)) return 'vector';
    if (PHOTO.test(text)) return 'photo';
  }
  // A general graphic-design lesson opens the vector side (shapes, type, logos).
  return texts.some((t) => t && GRAPHIC.test(t)) ? 'vector' : null;
}

export function studioTourHref(mode: StudioMode): string {
  return `/dashboard/tools/design-studio?mode=${mode}&tour=1`;
}

const TASK_KEY = 'cdc.designStudio.tourTask';
const TASK_MAX = 600;
const TASK_TTL_MS = 30 * 60 * 1000;

export function rememberStudioTask(text: string): void {
  try {
    localStorage.setItem(TASK_KEY, JSON.stringify({ text: text.slice(0, TASK_MAX), at: Date.now() }));
  } catch {
    /* storage blocked: the tour simply runs without the task card */
  }
}

/** The task handed over by a lesson in the last 30 minutes; removed once read. */
export function readStudioTask(): string | null {
  try {
    const raw = localStorage.getItem(TASK_KEY);
    if (!raw) return null;
    localStorage.removeItem(TASK_KEY);
    const parsed = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof parsed.text !== 'string' || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > TASK_TTL_MS) return null;
    return parsed.text.slice(0, TASK_MAX);
  } catch {
    return null;
  }
}
