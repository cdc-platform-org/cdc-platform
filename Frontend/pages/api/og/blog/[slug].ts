// Share image of a published article (/blog/<slug>): its cover as the full 1200x630 picture, else the dark brand card.
// Shared logic (visibility, fallback, caching) in lib/ogEntityRoute.ts.
import { entityOgHandler } from '../../../../lib/ogEntityRoute';
import { fetchBlogMeta } from '../../../../lib/ogEntityMeta';

export default entityOgHandler('slug', fetchBlogMeta, { ka: 'სტატია CDC-ზე', en: 'Article on CDC' });
