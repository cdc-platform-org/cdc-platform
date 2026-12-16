-- English twins of the course card/hero images (nullable, additive).
ALTER TABLE "Course" ADD COLUMN "thumbnailUrlEn" TEXT,
ADD COLUMN "coverImageUrlEn" TEXT;
