/**
 * Studio pipeline — one command ("შექმენი 5 ზამთრის პრინტი") -> a job of N
 * products made by the product agent and saved for admin approval.
 * Stage 1: design + CDC store. Etsy and social steps: stages 3–4.
 * Plan parsing: ./plan.ts · jobs and runner: ./runner.ts ·
 * admin/CLI API: routes/admin/adminStudioPipeline.ts · CLI: Backend/scripts/studio.ts.
 */
export { parseCommand, pipelinePlanSchema, normalizePlan, MAX_ITEMS } from './plan';
export type { PipelinePlan } from './plan';
export { createJob, startJob, cancelJob, resumePipelineJobs, buildReport, isJobActive } from './runner';
export type { PipelineReport } from './runner';
