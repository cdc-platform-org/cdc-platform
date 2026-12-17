// Share image of a public product (/store/<id>): its cover photo as the full 1200x630 picture, else the dark brand card.
// Shared logic (visibility, fallback, caching) in lib/ogEntityRoute.ts.
import { entityOgHandler } from '../../../../lib/ogEntityRoute';
import { fetchProductMeta } from '../../../../lib/ogEntityMeta';

export default entityOgHandler('id', fetchProductMeta, { ka: 'პროდუქტი CDC-ზე', en: 'Product on CDC' });
