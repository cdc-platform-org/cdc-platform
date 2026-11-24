/**
 * CDC Studio brand kit (module 6 of the Autonomous CMO): config, Georgian-safe
 * typography, slide templates, reel normaliser, product visual builders.
 */
export { brandKit, COPY } from './config';
export type { BrandKit, Locale } from './config';
export { measureText, wrapText, textLine, textBlock } from './typography';
export { renderSlide, artworkBox, DEFAULT_SIZES, STORY_SAFE } from './templates';
export type { TemplateId, SlideData, RenderedSlide, SizeEntry } from './templates';
export { normaliseReel, buildReelArgs, probeMedia, REEL } from './reel';
export { visualInput, cleanTitle, buildCarouselSlides, buildCarousel, buildStory, buildPin, buildReel, renderReel, productImages } from './product';
export type { MediaItem, VisualInput, VisualDeps } from './product';
