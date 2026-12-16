-- English twins of the course card/hero images (nullable, additive).
ALTER TABLE "courses" ADD COLUMN "thumbnailUrlEn" TEXT,
ADD COLUMN "coverImageUrlEn" TEXT;
