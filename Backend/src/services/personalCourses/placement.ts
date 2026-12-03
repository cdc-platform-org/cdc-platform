/**
 * Personal courses - where a course may go: the one rule shared by "build a course" and "move a course". Pure, no database.
 * Exports: Placement, placeCourse, demotionTarget, planRequired.
 *
 * Called twice for a new course: before the AI call (fail fast, nothing is paid for a refusal) and again INSIDE the transaction that
 * stores it, under the learner's list lock, on freshly counted rows - the syllabus takes ~30 s to write, and a second tab, a second
 * build or a move in the meantime must not push the lists past their caps. `counts` never includes the course that is being moved.
 * The course that gives up the focus slot (swap) keeps all its progress and goes to ACTIVE (monthly pass, if there is room) or BACKLOG.
 */
import { PersonalPlan, upgradeOffers } from './plan';
import { Counts } from './priority';
import { LIMITS, PersonalCourseError, Priority } from './types';

export interface Placement {
  /** Where the course ends up (a build that lost the focus slot to a parallel request becomes an idea). */
  priority: Priority;
  /** Where the current focus course goes when this one takes its place (null = nobody moves). */
  demoteFocusTo: Priority | null;
}

export const planRequired = () => new PersonalCourseError(402, 'Start the free trial or choose a pass to build and learn a course.', 'PLAN_REQUIRED', { offers: upgradeOffers() });

const backlogCap = (plan: PersonalPlan): number => (plan.tier === 'MONTHLY' ? LIMITS.backlogMonthly : LIMITS.backlogSingle);

/** Where the course that loses the focus slot goes: next to the focus course with a monthly pass, otherwise into the backlog. */
export function demotionTarget(plan: PersonalPlan, counts: Counts): Priority {
  if (plan.tier === 'MONTHLY' && counts.active < LIMITS.activeParallel) return 'ACTIVE';
  if (counts.backlog < backlogCap(plan)) return 'BACKLOG';
  throw new PersonalCourseError(409, 'The list of saved ideas is full; archive one first.', 'BACKLOG_FULL', { offers: upgradeOffers() });
}

export function placeCourse(input: {
  plan: PersonalPlan;
  counts: Counts;
  target: Priority;
  /** The learner agreed that this course takes the focus slot from the course that holds it. */
  swap: boolean;
  /** Focus slot taken and no swap: ask the learner (ASK, a refusal with the offers) or keep the work as an idea (SAVE_AS_IDEA). */
  focusBusy: 'ASK' | 'SAVE_AS_IDEA';
  /** A new course (needs a plan even as an idea) or an existing one being moved (parking it is always allowed). */
  creating: boolean;
  currentFocus: { id: string; title: string } | null;
}): Placement {
  const { plan, counts, target } = input;
  if (counts.open >= LIMITS.totalOpen) throw new PersonalCourseError(409, 'You have reached the limit of open courses; archive one first.', 'COURSE_LIMIT');

  const asIdea = (): Placement => {
    if (counts.backlog >= backlogCap(plan)) throw new PersonalCourseError(409, 'The list of saved ideas is full; archive one first.', 'BACKLOG_FULL', { offers: upgradeOffers() });
    return { priority: 'BACKLOG', demoteFocusTo: null };
  };

  if (target === 'BACKLOG') {
    if (input.creating && plan.tier === 'NONE') throw planRequired();
    return asIdea();
  }
  if (plan.tier === 'NONE') throw planRequired();

  if (target === 'ACTIVE') {
    if (plan.tier !== 'MONTHLY') throw new PersonalCourseError(402, 'Learning several courses in parallel needs the monthly pass.', 'NEEDS_MONTHLY', { offers: upgradeOffers() });
    if (counts.active >= LIMITS.activeParallel) throw new PersonalCourseError(409, 'The list of parallel courses is full.', 'ACTIVE_FULL');
    return { priority: 'ACTIVE', demoteFocusTo: null };
  }

  // FOCUS_NOW
  if (counts.focus === 0) return { priority: 'FOCUS_NOW', demoteFocusTo: null };
  if (input.swap) return { priority: 'FOCUS_NOW', demoteFocusTo: demotionTarget(plan, counts) };
  if (input.focusBusy === 'SAVE_AS_IDEA') return asIdea();
  throw new PersonalCourseError(409, 'Another course holds the focus slot.', 'FOCUS_OCCUPIED', { currentFocus: input.currentFocus, offers: upgradeOffers() });
}
