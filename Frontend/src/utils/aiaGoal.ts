// The learning goal a visitor typed on the Aia landing, carried to the screening dialog of "Lego Aia"
// (src/components/personalCourses/ScreeningDialog.tsx) through the diagnostic and sign-up in between.
// sessionStorage only (gone when the tab closes), at most 300 characters (the same limit as the dialog's field).
const KEY = 'cdc_aia_goal';
const MAX = 300;

export function saveAiaGoal(goal: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = goal.trim().slice(0, MAX);
    if (clean) window.sessionStorage.setItem(KEY, clean);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked (private mode): the goal is simply typed again later.
  }
}

export function readAiaGoal(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.sessionStorage.getItem(KEY) ?? '').slice(0, MAX);
  } catch {
    return '';
  }
}
