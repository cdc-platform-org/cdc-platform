// Share image of a published live training (/live-trainings/<id>): its thumbnail as the full 1200x630 picture, else the dark
// brand card. Shared logic (visibility, fallback, caching) in lib/ogEntityRoute.ts.
import { entityOgHandler } from '../../../../lib/ogEntityRoute';
import { fetchLiveTrainingMeta } from '../../../../lib/ogEntityMeta';

export default entityOgHandler('id', fetchLiveTrainingMeta, { ka: 'ლაივ ტრენინგი CDC-ზე', en: 'Live training on CDC' });
