export type ProjectStatus = 'DRAFT' | 'PUBLISHED';

/** A YouTube / Vimeo / Bunny Stream link or an uploaded video file (Backend services/content/projectVideos.ts). */
export interface ProjectVideo {
  url: string;
  title?: string;
}

export interface Project {
  id: string;
  title: string;
  date: string;
  location: string | null;
  shortDescription: string;
  fullContent: string;
  coverImage: string;
  galleryImages: string[];
  /** Missing only in answers from a backend older than the project editor. */
  videos?: ProjectVideo[];
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}
