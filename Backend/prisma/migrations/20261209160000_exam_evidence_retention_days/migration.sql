-- Retention period shown to the student at consent time (exam violation evidence). Additive: one nullable column.
ALTER TABLE "exam_submissions" ADD COLUMN "evidenceRetentionDays" INTEGER;
