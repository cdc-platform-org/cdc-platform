// Share image of a public course (/courses/<id>): its cover (or thumbnail) as the full 1200x630 picture, else the dark brand card.
// Shared logic (visibility, fallback, caching) in lib/ogEntityRoute.ts.
import { entityOgHandler } from '../../../../lib/ogEntityRoute';
import { fetchCourseMeta } from '../../../../lib/ogEntityMeta';

export default entityOgHandler('id', fetchCourseMeta, { ka: 'კურსი CDC-ზე', en: 'Course on CDC' });
