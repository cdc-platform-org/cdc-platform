// Optional model drafting, over plain REST to the providers the backend already uses (Azure OpenAI, then Gemini).
// The model only drafts: storyboard.mjs validates everything it returns before it can drive a browser.

// The backend also accepts the older AZURE_OPENAI_DEPLOYMENT name (utils/env.ts).
const deploymentOf = (env) => env.AZURE_OPENAI_DEPLOYMENT_NAME || env.AZURE_OPENAI_DEPLOYMENT;

export function llmProvider(env) {
  if (env.AZURE_OPENAI_API_KEY && env.AZURE_OPENAI_ENDPOINT && deploymentOf(env)) return 'azure-openai';
  return env.GEMINI_API_KEY ? 'gemini' : null;
}

async function postJson(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Model request failed (HTTP ${res.status}).`);
  return res.json();
}

export async function askModelForJson(env, prompt) {
  const provider = llmProvider(env);
  if (!provider) throw new Error('No model configured (set AZURE_OPENAI_API_KEY/ENDPOINT/DEPLOYMENT_NAME or GEMINI_API_KEY).');
  let text;
  if (provider === 'azure-openai') {
    const base = env.AZURE_OPENAI_ENDPOINT.replace(/\/+$/, '');
    const version = env.AZURE_OPENAI_API_VERSION || '2024-10-21';
    const data = await postJson(
      `${base}/openai/deployments/${encodeURIComponent(deploymentOf(env))}/chat/completions?api-version=${version}`,
      { 'api-key': env.AZURE_OPENAI_API_KEY },
      { messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } },
    );
    text = data.choices?.[0]?.message?.content;
  } else {
    const data = await postJson(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      { 'x-goog-api-key': env.GEMINI_API_KEY },
      { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } },
    );
    text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  }
  return JSON.parse(String(text ?? '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
}
