-- English twins of the blog, live-training and studio-case images (nullable, additive).
ALTER TABLE "blog_posts" ADD COLUMN "imageUrlEn" TEXT;
ALTER TABLE "live_trainings" ADD COLUMN "thumbnailUrlEn" TEXT;
ALTER TABLE "studio_case_studies" ADD COLUMN "coverImageUrlEn" TEXT;
