/**
 * Homepage "study groups with Aia" onboarding: the four visitor roles and the dialog steps. Where each path ends
 * (routes, class-code rules, join errors) is in links.ts. There is no parent account in the backend, so a parent
 * leads a "family group" in the group tool and the child joins it with the group code.
 */
import { GraduationCap, HeartHandshake, School, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type StudyGroupRole = 'teacher' | 'student' | 'parent' | 'self';
/** Dialog steps; rules-* is the terms acknowledgment shown before a group is created. */
export type StudyGroupStep = 'role' | 'teacher' | 'parent' | 'student' | 'rules-teacher' | 'rules-parent';

export const ROLES: { key: StudyGroupRole; Icon: LucideIcon }[] = [
  { key: 'teacher', Icon: School },
  { key: 'student', Icon: GraduationCap },
  { key: 'parent', Icon: HeartHandshake },
  { key: 'self', Icon: Sparkles },
];
