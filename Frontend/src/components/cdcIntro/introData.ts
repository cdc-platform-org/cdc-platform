/**
 * Structure of the "What is CDC / why learn with us" block: which items and
 * advantages exist and which icon each gets. The words live in
 * public/locales/<lang>/cdcIntro.json under items.<key> and advantages.<key>.
 * Adding an item = one line here + the same keys in all 9 locale files
 * (pnpm run check:locales fails until every locale has them).
 */
import { Bot, Briefcase, ClipboardCheck, GraduationCap, Handshake, Languages, MessagesSquare, Rocket, ShieldCheck, Sparkles, Video } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const INTRO_ITEMS: ReadonlyArray<{ key: string; Icon: LucideIcon }> = [
  { key: 'courses', Icon: GraduationCap },
  { key: 'live', Icon: Video },
  { key: 'mentor', Icon: Handshake },
  { key: 'exams', Icon: ClipboardCheck },
  { key: 'tools', Icon: Sparkles },
  { key: 'forum', Icon: MessagesSquare },
  { key: 'gigs', Icon: Briefcase },
];

// Exactly four advantages (the brief); the Aia one is the 4-skill teacher.
export const INTRO_ADVANTAGES: ReadonlyArray<{ key: string; Icon: LucideIcon }> = [
  { key: 'aiTeacher', Icon: Bot },
  { key: 'aia', Icon: Languages },
  { key: 'proof', Icon: ShieldCheck },
  { key: 'work', Icon: Rocket },
];
