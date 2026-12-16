import { partialUpdate } from './partialUpdate';
import { z } from 'zod';

export const blogPostCreateSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(500),
  category: z.string().min(2).max(100),
  content: z.string().min(20),
  // English twins — optional, nullable to allow clearing a previously
  // auto-translated value. Public pages fall back to the Georgian fields
  // when these are unset (see routes/blog.ts and pages/blog).
  titleEn: z.string().min(3).max(200).optional().nullable(),
  descriptionEn: z.string().min(10).max(500).optional().nullable(),
  contentEn: z.string().min(20).optional().nullable(),
  imageUrl: z.string().url().optional().or(z.literal('')),
  imageUrlEn: z.string().url().optional().or(z.literal('')),
  published: z.boolean().optional().default(true),
});

export const blogPostUpdateSchema = partialUpdate(blogPostCreateSchema);

export const blogCommentSchema = z.object({
  content: z.string().trim().min(1, 'Comment cannot be empty.').max(2000),
  // Set only when replying to another comment on the same post — validated
  // against the post's own comment set in the route, not here.
  parentId: z.string().uuid().optional().nullable(),
});
