// Visual tokens of the three NFC card themes. Plain inline-style objects (not Tailwind classes) so the same card renders
// identically in the public page and in the admin phone-frame preview, and backdrop-filter / gradients need no safelist.
// "cdc-neon" follows the printed CDC card: night-blue grid, glowing cyan-violet ring, glass buttons.
import type { CSSProperties } from 'react';
import type { NfcTheme } from './types';

export interface ThemeTokens {
  /** Solid colour behind everything (also the browser theme-color). */
  base: string;
  page: CSSProperties;
  /** Neon grid + floor perspective; the dark/light themes stay flat. */
  grid: boolean;
  name: CSSProperties;
  title: CSSProperties;
  muted: CSSProperties;
  ring: CSSProperties;
  ringInner: string;
  glass: CSSProperties;
  glassText: CSSProperties;
  iconBadge: CSSProperties;
  primary: CSSProperties;
  modal: CSSProperties;
}

const NEON: ThemeTokens = {
  base: '#0b0726',
  page: { background: 'radial-gradient(120% 55% at 50% 0%, #1b1058 0%, #0b0726 52%, #070418 100%)', color: '#ffffff' },
  grid: true,
  name: { color: '#ffffff', textShadow: '0 0 18px rgba(103,232,249,0.55), 0 0 2px rgba(255,255,255,0.8)' },
  title: { backgroundImage: 'linear-gradient(90deg,#e879f9,#818cf8 50%,#67e8f9)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' },
  muted: { color: 'rgba(199,210,254,0.82)' },
  ring: { background: 'linear-gradient(135deg,#22d3ee,#a855f7 55%,#e879f9)', boxShadow: '0 0 34px rgba(168,85,247,0.55), 0 0 12px rgba(34,211,238,0.55)' },
  ringInner: '#0b0726',
  glass: {
    background: 'linear-gradient(180deg, rgba(255,255,255,0.11), rgba(255,255,255,0.04))',
    border: '1px solid rgba(125,211,252,0.42)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 0 22px rgba(99,102,241,0.22)',
    backdropFilter: 'blur(14px)',
    WebkitBackdropFilter: 'blur(14px)',
    color: '#ffffff',
  },
  glassText: { color: '#ffffff' },
  iconBadge: { background: 'linear-gradient(135deg,#22d3ee,#8b5cf6 60%,#d946ef)', color: '#ffffff', boxShadow: '0 0 14px rgba(139,92,246,0.55)' },
  primary: {
    background: 'linear-gradient(90deg,#06b6d4,#6366f1 55%,#d946ef)',
    color: '#ffffff',
    border: '1px solid rgba(255,255,255,0.35)',
    boxShadow: '0 0 30px rgba(99,102,241,0.6), inset 0 1px 0 rgba(255,255,255,0.35)',
  },
  modal: { background: 'rgba(11,7,38,0.96)', border: '1px solid rgba(125,211,252,0.45)', boxShadow: '0 0 60px rgba(99,102,241,0.45)', color: '#ffffff' },
};

const DARK: ThemeTokens = {
  base: '#0e1013',
  page: { background: 'linear-gradient(180deg,#14171c 0%,#0e1013 60%)', color: '#f4f5f7' },
  grid: false,
  name: { color: '#ffffff' },
  title: { color: '#67e8f9' },
  muted: { color: 'rgba(214,219,228,0.75)' },
  ring: { background: 'linear-gradient(135deg,#22d3ee,#3b82f6)', boxShadow: '0 0 0 1px rgba(255,255,255,0.08), 0 10px 30px rgba(0,0,0,0.5)' },
  ringInner: '#0e1013',
  glass: { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)', color: '#f4f5f7' },
  glassText: { color: '#f4f5f7' },
  iconBadge: { background: 'linear-gradient(135deg,#22d3ee,#3b82f6)', color: '#04111f' },
  primary: { background: 'linear-gradient(90deg,#06b6d4,#3b82f6)', color: '#04111f', border: '1px solid rgba(255,255,255,0.25)', boxShadow: '0 8px 24px rgba(6,182,212,0.35)' },
  modal: { background: '#14171c', border: '1px solid rgba(255,255,255,0.16)', boxShadow: '0 20px 60px rgba(0,0,0,0.6)', color: '#f4f5f7' },
};

const LIGHT: ThemeTokens = {
  base: '#f4f5fb',
  page: { background: 'linear-gradient(180deg,#ffffff 0%,#f4f5fb 70%)', color: '#14122b' },
  grid: false,
  name: { color: '#14122b' },
  title: { color: '#6d28d9' },
  muted: { color: '#5b5876' },
  ring: { background: 'linear-gradient(135deg,#7c3aed,#22d3ee)', boxShadow: '0 10px 30px rgba(109,40,217,0.25)' },
  ringInner: '#ffffff',
  glass: { background: '#ffffff', border: '1px solid rgba(99,102,241,0.25)', boxShadow: '0 4px 16px rgba(76,29,149,0.08)', color: '#14122b' },
  glassText: { color: '#14122b' },
  iconBadge: { background: 'linear-gradient(135deg,#7c3aed,#22d3ee)', color: '#ffffff' },
  primary: { background: 'linear-gradient(90deg,#7c3aed,#4f46e5)', color: '#ffffff', border: '1px solid rgba(79,70,229,0.5)', boxShadow: '0 8px 24px rgba(79,70,229,0.35)' },
  modal: { background: '#ffffff', border: '1px solid rgba(99,102,241,0.25)', boxShadow: '0 20px 60px rgba(76,29,149,0.25)', color: '#14122b' },
};

export function themeTokens(theme: string): ThemeTokens {
  const known: Record<NfcTheme, ThemeTokens> = { 'cdc-neon': NEON, dark: DARK, light: LIGHT };
  return known[theme as NfcTheme] ?? NEON;
}
