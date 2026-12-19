/**
 * One place that turns the Aia modules' typed errors into HTTP responses, so
 * routes/liveAvatar.ts and routes/languageTeacher.ts answer identically.
 * A limit hit is 429 with a machine-readable `code` and a `suggest` hint the
 * UI uses to offer audio-only ('light') or text mode — the limit is enforced
 * here on the API, the UI only reacts to it.
 */
import { Response } from 'express';
import { AzureSpeechError } from '../ai/azureSpeechService';
import { GeminiTtsError } from '../ai/geminiTtsService';
import { LanguageTeacherError } from '../languageTeacher/exerciseSchemas';
import { SimliError } from './simliSession';
import { LimitError } from './usageLedger';
import { VideoSessionNotFoundError } from './videoSessions';

/** Returns true when it answered; false means "not one of ours — rethrow". */
export function respondWithKnownError(res: Response, err: unknown): boolean {
  if (err instanceof LimitError) {
    res.status(err.status).json({ message: err.message, code: err.code, suggest: err.suggest });
    return true;
  }
  if (err instanceof VideoSessionNotFoundError || err instanceof SimliError || err instanceof AzureSpeechError || err instanceof GeminiTtsError || err instanceof LanguageTeacherError) {
    res.status(err.status).json({ message: err.message });
    return true;
  }
  return false;
}
