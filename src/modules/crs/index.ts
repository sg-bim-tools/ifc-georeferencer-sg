// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
export type {
  CrsBbox,
  CrsDef,
  CrsError,
  CrsKind,
  CrsLookupState,
  CrsOption,
  VerticalDatumOption,
} from "./types";
export {
  getManifestSnapshot,
  getResolutionState,
  lookupCrs,
  prefetchCrsManifest,
  subscribeManifest,
  subscribeResolution,
  type ManifestSnapshot,
} from "./manifest";
export { filterCrsOptions, filterVerticalDatumOptions } from "./options";
export {
  transformProjectedToWgs84,
  transformWgs84ToProjected,
  type TransformError,
} from "./transform";
export { projectLocalToWgs84, type LngLat } from "./project-local";
export { mapRotationCorrection } from "./map-rotation";
export { deriveCrsViewTarget, type CrsViewTarget } from "./view-target";
export { parseEpsgCode } from "./parse";
export { DEFAULT_EPSG_CODE, needsVerticalDatumHint } from "./defaults";
export {
  validateProjectedAnchor,
  type AnchorValidation,
} from "./validate-projected-anchor";
