// Course image links: '' removes the image, http(s) and /paths are accepted, script-like links are refused.
import { courseUpdateSchema } from '../courseSchemas';

describe('courseUpdateSchema image links', () => {
  it.each(['', 'https://cdn.example.com/a.jpg', '/uploads/a.png'])('accepts %p', (v) => {
    expect(courseUpdateSchema.safeParse({ coverImageUrl: v, thumbnailUrl: v }).success).toBe(true);
  });
  it.each(['javascript:alert(1)', 'data:text/html,x', 'ftp://x/y.png'])('rejects %p', (v) => {
    expect(courseUpdateSchema.safeParse({ coverImageUrl: v }).success).toBe(false);
    expect(courseUpdateSchema.safeParse({ thumbnailUrl: v }).success).toBe(false);
  });
  it('leaves an omitted image untouched', () => {
    const r = courseUpdateSchema.safeParse({ title: 'Some title' });
    expect(r.success && r.data.coverImageUrl).toBeUndefined();
  });
});
