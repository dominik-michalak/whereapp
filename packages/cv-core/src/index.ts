export { loadOpenCV, opencvVersion, wasmHeapBytes, type CV } from './opencv';
export { withMats, liveTrackedCount, type Track, type Deletable } from './mats';
export { DEFAULTS, resolveParams, type SearchParams } from './defaults';
export * from './color';
export * from './types';
export { iou, clipRect } from './geometry';
export { alphaBounds, cropRgba } from './image';
export { extractPalette, seededRandom } from './palette';
export {
  buildReferenceModel,
  buildColorModel,
  hasUsableAlpha,
  NeedsSegmentationError,
} from './reference';
export { segmentReference, type Segmentation } from './segment';
export { searchScene, confidenceOf, type SearchOptions } from './search';
