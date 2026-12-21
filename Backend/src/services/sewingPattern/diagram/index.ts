/**
 * Sewing pattern studio — front/back technical flats derived from the pattern itself.
 * Public surface of diagram/: the PatternDiagramSpec type, its derivation (derive.ts), the routed renderers (render.ts),
 * validation (validate.ts) and contour helpers for imported DXF/SVG outlines (contours.ts).
 * flatSketch.ts is the adapter the PDF cover, mockups and step diagrams call.
 */
export type * from './types';
export { deriveDiagramSpec, diagramSpecForPattern, withImportedContours, GARMENT_SILHOUETTE, SET_COMPONENTS, type DiagramPieceInput } from './derive';
export { buildGarmentViews, renderView, viewsToSvg, primsBox, type BuildOptions } from './render';
export { validateDiagramSpec, validateViews, expectedFeatures, REQUIRED_FEATURES, DiagramValidationError } from './validate';
export { contourFromPoints, torsoRuns, legRuns, skirtRuns } from './contours';
export { FABRIC, RIB } from './draw';
