-- Admin-only AI lesson artifacts (slides, audio drill, practice), keyed by language. Additive and nullable.
ALTER TABLE "lessons" ADD COLUMN "generatedContent" JSONB;
