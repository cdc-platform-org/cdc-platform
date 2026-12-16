/**
 * Thumbnail and cover of one course, edited from the /admin/course-agent list. An upload is stored at once;
 * a pasted or removed link is stored by the button below.
 */
import { useEffect, useState } from 'react';
import { getCourses, updateCourse, uploadCourseCoverImage, uploadCourseThumbnail } from '../../../services/courseService';
import ImageField from '../imageField/ImageField';
import { localizeReadyCourseImages } from '../../../services/readyCourseService';
import { bannerErrorMessage } from '../../../services/bannerLocalizeService';
import EnglishImageField from '../imageField/EnglishImageField';
import { courseCoverSpec, courseThumbnailSpec } from '../imageField/imageSpecs';

export default function CourseImagesPanel({ courseId }: { courseId: string }) {
  const [images, setImages] = useState<{ thumbnailUrl: string; coverImageUrl: string; thumbnailUrlEn: string; coverImageUrlEn: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    // The admin list is the one endpoint that also returns drafts.
    getCourses(true)
      .then((courses) => {
        const course = courses.find((c) => c.id === courseId);
        if (!course) return setMessage('კურსი ვერ მოიძებნა.');
        setImages({ thumbnailUrl: course.thumbnailUrl ?? '', coverImageUrl: course.coverImageUrl ?? '', thumbnailUrlEn: course.thumbnailUrlEn ?? '', coverImageUrlEn: course.coverImageUrlEn ?? '' });
      })
      .catch(() => setMessage('სურათები ვერ ჩაიტვირთა.'));
  }, [courseId]);

  if (!images) return <p className="mt-3 text-xs text-gray-500">{message || 'იტვირთება…'}</p>;

  const set = (key: keyof typeof images) => (url: string) => {
    setMessage('');
    setImages((prev) => prev && { ...prev, [key]: url });
  };
  // Both missing English images in one go (the agent route); filled in here and stored at once by the server.
  const makeBoth = async () => {
    setSaving(true);
    setMessage('');
    try {
      const out = await localizeReadyCourseImages(courseId);
      setImages((prev) => prev && { ...prev, thumbnailUrlEn: out.thumbnailUrlEn ?? '', coverImageUrlEn: out.coverImageUrlEn ?? '' });
      setMessage(`შეიქმნა და შენახულია: ${out.made} ✓`);
    } catch (err) {
      setMessage(bannerErrorMessage(err, 'EN ბანერები ვერ შეიქმნა.'));
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      await updateCourse(courseId, { thumbnailUrl: images.thumbnailUrl.trim(), coverImageUrl: images.coverImageUrl.trim(), thumbnailUrlEn: images.thumbnailUrlEn.trim(), coverImageUrlEn: images.coverImageUrlEn.trim() });
      setMessage('შენახულია ✓');
    } catch {
      setMessage('შენახვა ვერ მოხერხდა. ბმული http(s):// ან / -ით უნდა იწყებოდეს.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-gray-200 p-3">
      <div className="grid gap-4 md:grid-cols-2">
        <ImageField label="ბარათის სურათი (thumbnail)" spec={courseThumbnailSpec()} value={images.thumbnailUrl} onChange={set('thumbnailUrl')}
          onUpload={async (file) => (await uploadCourseThumbnail(courseId, file)).thumbnailUrl ?? ''} />
        <ImageField label="კურსის გვერდის ქავერი" spec={courseCoverSpec()} value={images.coverImageUrl} onChange={set('coverImageUrl')}
          onUpload={async (file) => (await uploadCourseCoverImage(courseId, file)).coverImageUrl ?? ''} />
        <EnglishImageField label="ბარათის სურათი — EN (ყველა სხვა ენისთვის)" spec={courseThumbnailSpec()} kaUrl={images.thumbnailUrl} value={images.thumbnailUrlEn} onChange={set('thumbnailUrlEn')} />
        <EnglishImageField label="კურსის გვერდის ქავერი — EN (ყველა სხვა ენისთვის)" spec={courseCoverSpec()} kaUrl={images.coverImageUrl} value={images.coverImageUrlEn} onChange={set('coverImageUrlEn')} />
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={saving} onClick={save} className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          {saving ? 'ინახება…' : 'სურათების შენახვა'}
        </button>
        {(images.thumbnailUrl && !images.thumbnailUrlEn) || (images.coverImageUrl && !images.coverImageUrlEn) ? (
          <button type="button" disabled={saving} onClick={makeBoth} className="rounded-md border border-indigo-300 px-3 py-1.5 text-xs font-semibold text-indigo-700 disabled:opacity-50">
            ✨ ორივე EN ბანერის შექმნა (KA-დან)
          </button>
        ) : null}
        {message && <span role="status" className="text-xs text-gray-600">{message}</span>}
      </div>
    </div>
  );
}
