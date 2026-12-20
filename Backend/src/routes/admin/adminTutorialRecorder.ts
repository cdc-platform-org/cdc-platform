/**
 * Admin side of the tutorial recorder job, mounted inside routes/admin/adminVideoTutorials.ts at `/recorder`
 * (so `/api/admin/video-tutorials/recorder`, SUPER_ADMIN / MANAGER, authenticated by that router).
 *   GET  /storyboards            the click scripts the recorder can play + whether the Azure job is set up
 * Stage 1, the script (never records, never voices; services/videoTutorials/agentScripts.ts):
 *   GET  /scripts?storyboard=    the saved script of each language
 *   POST /scripts/prepare        { storyboard, language, mode: default|manual } -> an unsaved draft (a model call only for a
 *                                language without written lines in mode default)
 *   PUT  /scripts                { storyboard, language, steps[] } -> validated and saved (no model call)
 * Stage 2, the recording (voice + container run):
 *   GET  /jobs?itemKey=          recordings of one item (newest first)
 *   POST /jobs                   { itemKey, storyboard, languages[], scriptVersions{lang: savedAt} } -> the saved scripts of those
 *                                languages are copied into the job (refused without them), queued, and the Azure job is asked to start
 *   POST /jobs/:id/launch        asks the Azure job to start again (a queued request whose start failed or was missed)
 *   POST /jobs/:id/publish       { language } -> that language becomes the item's public video (after the admin watched it)
 *   POST /jobs/:id/close         the job is put away (its videos stay unpublished); a queued one is withdrawn
 * Queue: services/videoTutorials/recorderJobs.ts; start: recorderLauncher.ts; the job's own calls: routes/tutorialRecorderWorker.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import { getTutorialItem } from '../../services/videoTutorials/items';
import { TUTORIAL_LANGUAGES, TutorialLanguage, isTutorialLanguage } from '../../services/videoTutorials/plan';
import { isItemBusy, saveLanguageResult } from '../../services/videoTutorials/jobs';
import { AGENT_STORYBOARDS, isAgentStoryboard } from '../../services/videoTutorials/agentStoryboards';
import { AgentScriptError, listScripts, prepareScript, saveScript, scriptsForRecording } from '../../services/videoTutorials/agentScripts';
import { prepareAgentScriptBody, saveAgentScriptBody } from '../../schemas/agentScriptSchemas';
import { RecorderJob, listJobs, newJobId, updateJobs } from '../../services/videoTutorials/recorderJobs';
import { isRecorderConfigured, startRecorderExecution } from '../../services/videoTutorials/recorderLauncher';

const router = Router();

router.get('/storyboards', (_req: Request, res: Response) => {
  res.json({ data: { storyboards: AGENT_STORYBOARDS, configured: isRecorderConfigured() } });
});

// ---- Stage 1: the script -------------------------------------------------------------------------------------------------

const storyboardName = (slug: string) => AGENT_STORYBOARDS.find((s) => s.slug === slug)?.name ?? slug;

router.get('/scripts', async (req: Request, res: Response) => {
  const storyboard = typeof req.query.storyboard === 'string' ? req.query.storyboard : '';
  if (!isAgentStoryboard(storyboard)) return res.status(400).json({ message: 'Unknown walkthrough script.' });
  res.json({ data: { scripts: await listScripts(storyboard) } });
});

// A draft can cost one model call (a language with no written lines): a generous cap that still stops a runaway loop.
const prepareLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 40, message: 'Too many script drafts. Please try again later.' });
router.post('/scripts/prepare', prepareLimit, async (req: Request, res: Response) => {
  const parsed = prepareAgentScriptBody.safeParse(req.body ?? {});
  if (!parsed.success || !isAgentStoryboard(parsed.data.storyboard)) return res.status(400).json({ message: parsed.success ? 'Unknown walkthrough script.' : parsed.error.issues[0]?.message ?? 'Invalid request.' });
  try {
    const draft = await prepareScript({ ...parsed.data, title: storyboardName(parsed.data.storyboard) });
    res.json({ data: { draft } });
  } catch (err) {
    if (err instanceof AgentScriptError) return res.status(err.status).json({ message: err.message });
    throw err;
  }
});

router.put('/scripts', async (req: Request, res: Response) => {
  const parsed = saveAgentScriptBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // "Step 2: ..." so the admin finds the line to fix.
    const step = issue?.path[0] === 'steps' && typeof issue.path[1] === 'number' ? `Step ${issue.path[1] + 1}: ` : '';
    return res.status(400).json({ message: `${step}${issue?.message ?? 'Invalid script.'}` });
  }
  if (!isAgentStoryboard(parsed.data.storyboard)) return res.status(400).json({ message: 'Unknown walkthrough script.' });
  const script = await saveScript({ ...parsed.data, savedById: req.user!.id });
  await logAdminAction({ action: 'videoTutorial.agentScript.save', targetType: 'VideoTutorial', targetId: `${script.storyboard}:${script.language}`, performedById: req.user!.id });
  res.json({ data: { script } });
});

// ---- Stage 2: the recording ----------------------------------------------------------------------------------------------

router.get('/jobs', async (req: Request, res: Response) => {
  const itemKey = typeof req.query.itemKey === 'string' ? req.query.itemKey.slice(0, 120) : undefined;
  res.json({ data: { jobs: await listJobs(itemKey) } });
});

const createBody = z.object({
  itemKey: z.string().min(3).max(120),
  storyboard: z.string().refine(isAgentStoryboard, 'Unknown walkthrough script.'),
  languages: z.array(z.enum(TUTORIAL_LANGUAGES)).min(1).max(9),
  /** savedAt of each language's script as the admin saw it: a script changed elsewhere since is not recorded unseen. */
  scriptVersions: z.partialRecord(z.enum(TUTORIAL_LANGUAGES), z.string().max(40)),
});

// Each recording costs voice credits (Gemini/Azure) and a container run: a few per hour is plenty.
const startLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Too many recordings. Please try again later.' });
router.post('/jobs', startLimit, async (req: Request, res: Response) => {
  const parsed = createBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  const item = await getTutorialItem(parsed.data.itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  const languages = [...new Set(parsed.data.languages)];
  // Stage 2 records only what stage 1 saved: no script, no recording (and so no model writing the words unseen).
  const approved = await scriptsForRecording(parsed.data.storyboard, languages, parsed.data.scriptVersions);
  if (!approved.ok) return res.status(approved.status).json({ message: approved.message });
  const job: RecorderJob = {
    id: newJobId(),
    itemKey: item.key,
    title: item.title.en || item.title.ka,
    storyboard: parsed.data.storyboard,
    languages,
    scripts: approved.scripts,
    status: 'queued',
    createdAt: new Date().toISOString(),
    createdById: req.user!.id,
    results: {},
  };
  const refused = await updateJobs((jobs) => {
    // One open request per item: a second click while it waits or records would only pay twice.
    if (jobs.some((j) => j.itemKey === item.key && (j.status === 'queued' || j.status === 'recording'))) return { jobs, value: true };
    return { jobs: [...jobs, job], value: false };
  });
  if (refused) return res.status(409).json({ message: 'A recording of this item is already waiting or running.' });
  const launch = await startRecorderExecution();
  await updateJobs((jobs) => ({ jobs: jobs.map((j) => (j.id === job.id ? { ...j, launch } : j)), value: null }));
  await logAdminAction({ action: 'videoTutorial.agentRecording', targetType: 'VideoTutorial', targetId: item.key, performedById: req.user!.id });
  res.status(202).json({ data: { job: { ...job, launch } } });
});

// A queued request waits for a run of the Azure job. If the start failed, was not set up yet, or a run ended (killed) before it got
// to this request, the admin starts one again here; the run records everything that is queued.
router.post('/jobs/:id/launch', startLimit, async (req: Request, res: Response) => {
  const job = (await listJobs()).find((j) => j.id === req.params.id);
  if (!job || job.status !== 'queued') return res.status(409).json({ message: 'Only a waiting recording can be started again.' });
  const launch = await startRecorderExecution();
  const jobs = await updateJobs((all) => ({ jobs: all.map((j) => (j.id === job.id && j.status === 'queued' ? { ...j, launch } : j)), value: null }))
    .then(() => listJobs(job.itemKey));
  res.json({ data: { launch, jobs } });
});

const publishBody = z.object({ language: z.string().refine(isTutorialLanguage) });

router.post('/jobs/:id/publish', async (req: Request, res: Response) => {
  const parsed = publishBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Choose the language to publish.' });
  const language = parsed.data.language as TutorialLanguage;
  const job = (await listJobs()).find((j) => j.id === req.params.id);
  const result = job?.results[language];
  if (!job || job.status !== 'review' || !result) return res.status(409).json({ message: 'There is no finished video in this language to publish.' });
  const item = await getTutorialItem(job.itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  // A slide render of the same item would overwrite this video (or lose it in its own save) when it finishes.
  if (isItemBusy(item.key)) return res.status(409).json({ message: 'A video for this item is being made right now; publish when it has finished.' });
  const { publishedAt: _p, ...video } = result;
  await saveLanguageResult(item.key, item.title.en || item.title.ka, language, { ...video, renderedAt: new Date().toISOString(), source: 'screen-recording' });
  const publishedAt = new Date().toISOString();
  await updateJobs((jobs) => ({
    jobs: jobs.map((j) => (j.id === job.id && j.results[language] ? { ...j, results: { ...j.results, [language]: { ...j.results[language]!, publishedAt } } } : j)),
    value: null,
  }));
  await logAdminAction({ action: 'videoTutorial.agentRecording.publish', targetType: 'VideoTutorial', targetId: item.key, performedById: req.user!.id });
  res.json({ data: { jobs: await listJobs(job.itemKey) } });
});

router.post('/jobs/:id/close', async (req: Request, res: Response) => {
  const closed = await updateJobs((jobs) => {
    const job = jobs.find((j) => j.id === req.params.id);
    // A running recording cannot be called back; it is closed once it has finished.
    if (!job || job.status === 'recording') return { jobs, value: null };
    return { jobs: jobs.map((j) => (j.id === job.id ? { ...j, status: 'closed' as const } : j)), value: job.itemKey };
  });
  if (!closed) return res.status(409).json({ message: 'This recording cannot be closed now.' });
  res.json({ data: { jobs: await listJobs(closed) } });
});

export default router;
