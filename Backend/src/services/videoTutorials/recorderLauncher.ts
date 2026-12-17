// Starts one execution of the tutorial recorder (an Azure Container Apps Job, workers/tutorial-recorder) through Azure Resource
// Manager with the backend's managed identity. Nothing is passed to the execution: the job runs its own template and claims the
// queued recording from the backend (routes/tutorialRecorderWorker.ts), so no secret or user data travels in this call.
// Settings: TUTORIAL_RECORDER_JOB_RESOURCE_ID (the job's full resource id) and, on the identity, a role that may start the job.
// Without them the request stays queued and the admin page says the recorder is not set up.
import { DefaultAzureCredential } from '@azure/identity';

const RESOURCE_ID = /^\/subscriptions\/[0-9a-f-]{36}\/resourceGroups\/[\w.()-]{1,90}\/providers\/Microsoft\.App\/jobs\/[a-z0-9][a-z0-9-]{0,31}$/i;
const API_VERSION = '2024-03-01';

export function recorderJobResourceId(): string | null {
  const id = process.env.TUTORIAL_RECORDER_JOB_RESOURCE_ID?.trim();
  return id && RESOURCE_ID.test(id) ? id : null;
}

/** Whether the admin button can start recordings: the job to start and the key the job answers with are both set. */
export const isRecorderConfigured = () => !!recorderJobResourceId() && !!process.env.TUTORIAL_RECORDER_WORKER_KEY;

let credential: DefaultAzureCredential | null = null;

export async function startRecorderExecution(fetchImpl: typeof fetch = fetch): Promise<'started' | 'not-configured' | 'failed'> {
  const id = recorderJobResourceId();
  if (!id || !process.env.TUTORIAL_RECORDER_WORKER_KEY) return 'not-configured';
  try {
    credential ??= new DefaultAzureCredential();
    const token = await credential.getToken('https://management.azure.com/.default');
    if (!token) return 'failed';
    const res = await fetchImpl(`https://management.azure.com${id}/start?api-version=${API_VERSION}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return 'started';
    console.error(`[tutorialRecorder] starting the job answered HTTP ${res.status}`);
    return 'failed';
  } catch (err) {
    console.error('[tutorialRecorder] could not start the job:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}
