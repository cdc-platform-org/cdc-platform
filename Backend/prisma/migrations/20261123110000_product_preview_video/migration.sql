-- Product preview videos (productAgent/video/): additive columns only.
-- AlterTable
ALTER TABLE "digital_products" ADD COLUMN     "previewVideoPortraitUrl" TEXT;

-- AlterTable
ALTER TABLE "pipeline_items" ADD COLUMN     "videoError" TEXT,
ADD COLUMN     "videoPortraitUrl" TEXT,
ADD COLUMN     "videoSquareUrl" TEXT,
ADD COLUMN     "videoStatus" "PipelineStepStatus" NOT NULL DEFAULT 'NOT_ENABLED';

