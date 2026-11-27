/**
 * Access gate shared by the Aia routes (routes/liveAvatar.ts and
 * routes/languageTeacher.ts). Closed test: login AND an internal admin tier,
 * because Simli, Azure Speech and the LLM all bill per use and pricing /
 * entitlements are not decided yet. Opening this to ordinary accounts is a
 * one-line change here — the per-user daily limits (config/languageTeacher)
 * already apply to every caller.
 */
import { Request } from 'express';
import { authenticate, requireAdminRole } from './auth';

export const liveAvatarGuard = [authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER')];

/** Rate-limit key: per user (falls back to IP only if auth somehow did not run). */
export const byUser = (req: Request): string => req.user?.id ?? req.ip ?? 'unknown';
