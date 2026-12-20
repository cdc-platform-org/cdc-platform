// Optional model drafting, over plain REST to the providers the backend already uses (Azure OpenAI, then Gemini).
// The model only drafts: storyboard.mjs validates everything it returns before it can drive a browser.
// The Gemini text models are the backend's own order (Backend/src/utils/geminiModels.ts, kept equal by a test): a hard-coded
// 'gemini-2.5-flash' here answered HTTP 404 ("no longer available to new users") and broke every non-English recording (2026-12-20).
// Every failure names the step, the provider, the model and Google's/Azure's short reason, so a 404 can never hide its cause again.

// The backend also accepts the older AZURE_OPENAI_DEPLOYMENT name (utils/env.ts).
const deploymentOf = (env) => env.AZURE_OPENAI_DEPLOYMENT_NAME || env.AZURE_OPENAI_DEPLOYMENT;

/** Equal to GEMINI_MODEL_FALLBACK_SEQUENCE in Backend/src/utils/geminiModels.ts: the first that answers wins. */
export const GEMINI_TEXT_MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];

export function llmProvider(env) {
  if (env.AZURE_OPENAI_API_KEY && env.AZURE_OPENAI_ENDPOINT && deploymentOf(env)) return 'azure-openai';
  return env.GEMINI_API_KEY ? 'gemini' : null;
}

/** The provider's own one-line reason from an error body ({error: {message}} on both Gemini and Azure), cut short; never a header or key. */
export function shortReason(body) {
  let message = '';
  try { message = JSON.parse(body)?.error?.message ?? ''; } catch { message = ''; }
  return String(message || body || '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

export class ModelError extends Error {
  constructor({ step, provider, model, status, reason }) {
    super(`Model request failed (step: ${step}, ${provider} ${model}, ${status ? `HTTP ${status}` : 'no answer'}${reason ? `: ${reason}` : ''}).`);
    this.name = 'ModelError';
    this.status = status;
  }
}

async function postJson(url, headers, body, where, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    throw new ModelError({ ...where, status: 0, reason: err?.name === 'TimeoutError' ? 'timed out' : 'network error' });
  }
  if (!res.ok) throw new ModelError({ ...where, status: res.status, reason: shortReason(await res.text().catch(() => '')) });
  return res.json();
}

/** A retired/unknown model (404), a capacity limit (429) or a server error is worth the next model; a bad key or request is not. */
const tryNextModel = (err) => err instanceof ModelError && (err.status === 0 || err.status === 404 || err.status === 429 || err.status >= 500);

/**
 * JSON drafted by the configured model. `step` names what it is for ("translate ka", "storyboard") and goes into every error.
 * Gemini walks GEMINI_TEXT_MODELS in order; the last model's error is thrown, naming that model.
 */
export async function askModelForJson(env, prompt, { step = 'model', fetchImpl = fetch } = {}) {
  const provider = llmProvider(env);
  if (!provider) throw new Error(`No model configured for step "${step}" (set AZURE_OPENAI_API_KEY/ENDPOINT/DEPLOYMENT_NAME or GEMINI_API_KEY).`);
  let text;
  if (provider === 'azure-openai') {
    const base = env.AZURE_OPENAI_ENDPOINT.replace(/\/+$/, '');
    const version = env.AZURE_OPENAI_API_VERSION || '2024-10-21';
    const deployment = deploymentOf(env);
    const data = await postJson(
      `${base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(version)}`,
      { 'api-key': env.AZURE_OPENAI_API_KEY },
      { messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } },
      { step, provider: 'azure-openai', model: deployment },
      fetchImpl,
    );
    text = data.choices?.[0]?.message?.content;
  } else {
    let lastError;
    for (const model of GEMINI_TEXT_MODELS) {
      try {
        const data = await postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { 'x-goog-api-key': env.GEMINI_API_KEY },
          { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } },
          { step, provider: 'gemini', model },
          fetchImpl,
        );
        text = data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text;
        if (text) break;
        lastError = new ModelError({ step, provider: 'gemini', model, status: 200, reason: 'empty answer' });
      } catch (err) {
        if (!tryNextModel(err)) throw err;
        lastError = err;
      }
    }
    if (!text) throw lastError;
  }
  try {
    return JSON.parse(String(text ?? '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error(`The model answer for step "${step}" was not valid JSON.`);
  }
}
