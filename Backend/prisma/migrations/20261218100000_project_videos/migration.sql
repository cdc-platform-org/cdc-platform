-- Project editor (2026-12-18): videos per project (YouTube / Vimeo / Bunny Stream links or uploaded files).
-- Additive only: every existing project gets an empty list.
ALTER TABLE "projects" ADD COLUMN "videos" JSONB NOT NULL DEFAULT '[]';
