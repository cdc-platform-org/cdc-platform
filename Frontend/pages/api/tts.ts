import type { NextApiRequest, NextApiResponse } from 'next';
import { AZURE_TTS_OUTPUT_FORMAT, buildSsml, normalizeTextForSpeech } from '../../src/utils/speechSsml';
import { isGeorgianText } from '../../src/utils/georgianVoicePolicy';
import { createDailyBudget, createFixedWindowLimiter, createSessionVerifier } from '../../lib/ttsProxyGuards';

// Georgian is NOT served here (owner rule 2026-12-19: Georgian speech is Gemini TTS only): src/utils/naturalSpeech.ts sends it to the
// API's POST /tts/read-aloud, and this proxy refuses Georgian voices AND Georgian text (>= 20% Georgian letters as written or as
// spoken, the line the API accepts from, src/utils/georgianVoicePolicy.ts) so nothing Georgian can reach Azure, not even under an
// English voice name or behind a code fence that would outvote it as written.
// Signed-in callers only, with per-user caps and a daily character budget (lib/ttsProxyGuards.ts, per instance; why there is no
// per-IP cap is explained there): every request is a paid Azure call and must not be drainable anonymously or by free accounts. A signed-out reader gets 401, and the narrator continues with a matching browser voice for
// English or shows "sign in to listen". POST only: a GET would put the text in URLs and logs. History below.
//
// Server-side proxy for Georgian and English neural narration
// (src/components/ui/VIPAudioNarrator.tsx), backed by Azure Cognitive
// Services Speech's real, documented TTS REST API — replaces an earlier
// attempt at proxying Google Translate's undocumented translate_tts
// endpoint, which was abandoned after direct testing showed it rejects
// `tl=ka` outright (400, regardless of text) — Google Translate simply has
// no Georgian voice, on any request shape. Azure Speech does: ka-GE-EkaNeural
// (female) and ka-GE-GiorgiNeural (male), both real neural voices.
//
// Requires AZURE_SPEECH_KEY + AZURE_SPEECH_REGION in the environment (same
// "reads from env, never hardcoded, absence degrades cleanly" pattern as
// GEMINI_API_KEY/STRIPE_SECRET_KEY elsewhere in this codebase) — returns 501
// until those are set, which the frontend surfaces as a "needs an API key"
// message rather than a generic error.
const MAX_TEXT_LENGTH = 3000; // well within Azure's documented per-request SSML limit
// Includes the premium voice of every site locale (mirrors Backend/src/services/ai/speechVoices.ts).
const ALLOWED_VOICES = new Set([
  'en-US-AvaMultilingualNeural', 'en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-GuyNeural',
  'de-DE-SeraphinaMultilingualNeural', 'de-DE-KatjaNeural', 'es-ES-ElviraNeural', 'fr-FR-VivienneMultilingualNeural', 'fr-FR-DeniseNeural',
  'uk-UA-PolinaNeural', 'tr-TR-EmelNeural', 'hy-AM-AnahitNeural', 'az-AZ-BanuNeural',
]);
const DEFAULT_VOICE = 'en-US-JennyNeural';
const GEORGIAN_MESSAGE = 'Georgian read-aloud uses Gemini TTS: POST /tts/read-aloud on the API.';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
const verifySession = createSessionVerifier({ apiBase: API_BASE });
// A narration is one request per chunk of up to 1500 characters (naturalSpeech.splitSpeechText), fetched one after another while the
// previous chunk plays; speed changes play the same audio faster, so a reader needs a few requests a minute.
const perUserBurst = createFixedWindowLimiter({ max: 40, windowMs: 10 * 60_000 });
const perUserDay = createFixedWindowLimiter({ max: 200, windowMs: 24 * 60 * 60_000 });
/**
 * Azure characters per server day for this instance (TTS_PROXY_DAILY_CHARS, default 1,000,000, about USD 16 at neural-voice prices):
 * a ceiling that free accounts cannot multiply. It meters the whole SSML document, a little more than Azure bills, so short texts
 * cannot slip many calls under it. Once it is used up, English readers get 429 and the narrator continues with the
 * device's English voice. Per instance like the caps above, so the real ceiling is instances x this number.
 */
const DAILY_CHARS = Number(process.env.TTS_PROXY_DAILY_CHARS) > 0 ? Number(process.env.TTS_PROXY_DAILY_CHARS) : 1_000_000;
const charBudget = createDailyBudget(DAILY_CHARS);

function tooMany(res: NextApiResponse, retryAfterSec: number) {
  res.setHeader('Retry-After', String(retryAfterSec));
  return res.status(429).json({ error: 'Too many read-aloud requests. Please wait a little and try again.' });
}

// `text` narrated here can originate from user-generated content (forum
// posts, AI chat replies) — buildSsml escapes it so it can't break out of
// the <voice> element or inject its own SSML/XML, and also cleans it up
// (markdown, emoji, Georgian abbreviations, paragraph pauses) so the voice
// sounds natural. See src/utils/speechSsml.ts.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const session = await verifySession(req.headers.authorization);
  if (session.kind === 'none' || session.kind === 'invalid') {
    return res.status(401).json({ error: 'Sign in to listen to the narration.' });
  }
  if (session.kind === 'unavailable') {
    // Fail closed, like the API's own checkSession: a lookup that failed is not a session.
    res.setHeader('Retry-After', '5');
    return res.status(503).json({ error: 'Your sign-in could not be verified right now. Please try again in a moment.' });
  }
  for (const limiter of [perUserBurst, perUserDay]) {
    const userCheck = limiter.hit(session.userId);
    if (!userCheck.ok) return tooMany(res, userCheck.retryAfterSec);
  }

  const { text, voice, speed } = req.body ?? {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Missing text.' });
  }
  if (text.length > MAX_TEXT_LENGTH) return res.status(400).json({ error: `Text must not exceed ${MAX_TEXT_LENGTH} characters.` });

  // Allowlisted rather than escaped — this value also fills the SSML
  // `name`/`xml:lang` attributes (not just element text), so only known-
  // safe literals are accepted rather than trying to sanitize an attribute.
  if (typeof voice !== 'string') return res.status(400).json({ error: 'Missing voice.' });
  if (/^ka(-|$)/i.test(voice) || voice === 'gemini') return res.status(400).json({ error: GEORGIAN_MESSAGE, code: 'georgian_uses_gemini' });
  const effectiveVoice = ALLOWED_VOICES.has(voice) ? voice : DEFAULT_VOICE;
  const lang = effectiveVoice.split('-').slice(0, 2).join('-'); // 'en-US-JennyNeural' -> 'en-US'
  // The text is checked as well as the voice, both as written and as Azure will read it (buildSsml normalizes the same way):
  // Georgian text under an English voice name, or next to a code fence that outvotes it as written, would otherwise reach Azure.
  const spoken = normalizeTextForSpeech(text, lang);
  if (isGeorgianText(text) || isGeorgianText(spoken)) {
    return res.status(400).json({ error: GEORGIAN_MESSAGE, code: 'georgian_uses_gemini' });
  }

  const azureKey = process.env.AZURE_SPEECH_KEY;
  const azureRegion = process.env.AZURE_SPEECH_REGION;
  if (!azureKey || !azureRegion) {
    return res.status(501).json({ error: 'Azure Speech is not configured (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).' });
  }

  if (!spoken) {
    return res.status(400).json({ error: 'No readable text.' });
  }
  const rate = speed === undefined ? 1 : typeof speed === 'string' || typeof speed === 'number' ? Number(speed) : NaN;
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) {
    return res.status(400).json({ error: 'Speed must be between 0.5 and 2.' });
  }
  const ssml = buildSsml({ text, voiceShortName: effectiveVoice, locale: lang, speed: rate });
  // Held before the call, so parallel requests cannot all pass against the same remainder; counted below only if Azure answered.
  if (!charBudget.reserve(ssml.length)) {
    console.warn('[api/tts] daily Azure character budget used up on this instance');
    return tooMany(res, charBudget.secondsToNextDay());
  }
  let billed = false;

  try {
    const upstream = await fetch(`https://${azureRegion}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': azureKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': AZURE_TTS_OUTPUT_FORMAT,
        'User-Agent': 'cdc-platform-tts-proxy',
      },
      body: ssml,
      signal: AbortSignal.timeout(60_000),
    });

    if (!upstream.ok) {
      // Azure's 401/403 (bad key, wrong region) is an operator problem: answered as 501 like a missing key, so the narrator shows
      // "needs an API key" (a 401 from this proxy now means "sign in"). Everything else upstream is a 502 (not the caller's fault).
      console.error(`[api/tts] Azure Speech returned ${upstream.status}`);
      if (upstream.status === 401 || upstream.status === 403) return res.status(501).json({ error: 'Azure Speech rejected the configured key or region.' });
      return res.status(502).json({ error: 'Azure Speech request failed.' });
    }

    billed = true; // Azure answered with audio: the characters count even if reading the body fails below
    const audioBuffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.status(200).send(audioBuffer);
  } catch (error) {
    console.error('[api/tts] Azure Speech fetch failed:', error instanceof Error ? error.message : error);
    return res.status(502).json({ error: 'Azure Speech request failed.' });
  } finally {
    charBudget.release(ssml.length, billed);
  }
}
