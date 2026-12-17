// State of the admin project editor (pages/admin/projects/edit/[id].tsx): loads the project, keeps the edited copy, tells
// whether anything changed, and saves everything in one PUT /api/admin/projects/:id (Backend routes/admin/adminProjects.ts).
// Photo and video uploads happen right away (they return storage URLs); only the save writes them into the project, so
// "Cancel" leaves the project exactly as it was. Gallery rules (cover swap, order) live here so the cards stay simple.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getAdminProject, updateProject, AI_BUILDER_MAX_GALLERY } from '../../../../services/adminProjectsService';
import type { Project, ProjectStatus, ProjectVideo } from '../../../../types/project';
import { at } from '../../../../i18n/admin';

export interface ProjectForm {
  title: string;
  /** yyyy-mm-dd, the value of <input type="date">. */
  date: string;
  location: string;
  shortDescription: string;
  fullContent: string;
  coverImage: string;
  galleryImages: string[];
  videos: ProjectVideo[];
  status: ProjectStatus;
}

/** Each photo once, and the cover not again in the gallery: older rows may repeat one (it would double a React key). */
const galleryOf = (p: Project) => p.galleryImages.filter((url, i, all) => url !== p.coverImage && all.indexOf(url) === i);

const toForm = (p: Project): ProjectForm => ({
  title: p.title,
  date: p.date.slice(0, 10),
  location: p.location ?? '',
  shortDescription: p.shortDescription,
  fullContent: p.fullContent,
  coverImage: p.coverImage,
  galleryImages: galleryOf(p),
  videos: p.videos ?? [],
  status: p.status,
});

/** The first readable reason from the API: a message, or the first schema issue. */
export function apiErrorText(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { message?: unknown; errors?: Array<{ message?: unknown }> } } })?.response?.data;
  if (typeof data?.message === 'string') return at(data.message);
  const issue = data?.errors?.[0]?.message;
  return typeof issue === 'string' ? at(issue) : fallback;
}

export function useProjectEditor(id: string | null) {
  const [saved, setSaved] = useState<ProjectForm | null>(null);
  const [form, setForm] = useState<ProjectForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    getAdminProject(id)
      .then((p) => { if (live) { setSaved(toForm(p)); setForm(toForm(p)); } })
      .catch((err) => { if (live) setLoadError(err?.response?.status === 404 ? at('This project does not exist (it may have been deleted).') : at('The project could not be loaded.')); });
    return () => { live = false; };
  }, [id]);

  const dirty = useMemo(() => !!form && !!saved && JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  // Closing or reloading the tab with unsaved edits asks first (the browser shows its own wording).
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = useCallback(<K extends keyof ProjectForm>(key: K, value: ProjectForm[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setNotice(null);
  }, []);

  /** Cover + gallery together hold at most this many photos (the AI Builder's cap). */
  const photoRoom = form ? Math.max(0, AI_BUILDER_MAX_GALLERY - 1 - form.galleryImages.length) : 0;

  const gallery = useMemo(() => ({
    add: (urls: string[]) => setForm((f) => (f ? { ...f, galleryImages: [...f.galleryImages, ...urls].slice(0, AI_BUILDER_MAX_GALLERY - 1) } : f)),
    remove: (url: string) => setForm((f) => (f ? { ...f, galleryImages: f.galleryImages.filter((u) => u !== url) } : f)),
    move: (url: string, step: -1 | 1) => setForm((f) => {
      if (!f) return f;
      const list = [...f.galleryImages];
      const i = list.indexOf(url);
      const j = i + step;
      if (i < 0 || j < 0 || j >= list.length) return f;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...f, galleryImages: list };
    }),
    /** A gallery photo becomes the cover; the old cover moves to the front of the gallery (nothing is lost). */
    makeCover: (url: string) => setForm((f) => (f && f.galleryImages.includes(url) ? { ...f, coverImage: url, galleryImages: [f.coverImage, ...f.galleryImages.filter((u) => u !== url)] } : f)),
    /** A newly uploaded cover; the old one stays as the first gallery photo (to delete there if unwanted) unless the gallery is full. */
    replaceCover: (url: string) => setForm((f) => (f ? { ...f, coverImage: url, galleryImages: f.galleryImages.length >= AI_BUILDER_MAX_GALLERY - 1 ? f.galleryImages : [f.coverImage, ...f.galleryImages] } : f)),
    /** Removing the cover promotes the first gallery photo: a project always has a cover. */
    removeCover: () => setForm((f) => (f && f.galleryImages.length ? { ...f, coverImage: f.galleryImages[0], galleryImages: f.galleryImages.slice(1) } : f)),
  }), []);

  const validate = (f: ProjectForm): string | null => {
    if (!f.title.trim()) return at('Enter a title.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || Number.isNaN(Date.parse(f.date))) return at('Enter a valid date.');
    if (!f.shortDescription.trim()) return at('Enter a short description (it is shown on the project card).');
    if (!f.fullContent.trim()) return at('Write the description / content.');
    if (!f.coverImage) return at('Add a cover photo.');
    return null;
  };

  const save = async (): Promise<boolean> => {
    if (!id || !form) return false;
    const problem = validate(form);
    if (problem) { setError(problem); return false; }
    setSaving(true); setError(null); setNotice(null);
    try {
      const project = await updateProject(id, {
        title: form.title.trim(),
        date: form.date,
        location: form.location.trim() || null,
        shortDescription: form.shortDescription.trim(),
        fullContent: form.fullContent,
        coverImage: form.coverImage,
        galleryImages: form.galleryImages,
        videos: form.videos.map((v) => ({ url: v.url, ...(v.title?.trim() ? { title: v.title.trim() } : {}) })),
        status: form.status,
      });
      setSaved(toForm(project));
      setForm(toForm(project));
      setNotice(at('Changes saved.'));
      return true;
    } catch (err) {
      setError(apiErrorText(err, at('Saving failed. Please try again.')));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { form, saved, dirty, loadError, saving, error, notice, setError, update, gallery, photoRoom, save };
}

export type ProjectEditor = ReturnType<typeof useProjectEditor>;
