-- Studio pipeline QA gate: items whose pictures failed vision QA twice. Additive enum value.
-- AlterEnum
ALTER TYPE "PipelineJobStatus" ADD VALUE 'QA_FAILED';

