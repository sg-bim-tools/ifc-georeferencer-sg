// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * Barrel for web-ifc operations. Consumers import types and functions from
 * `../worker/ifc` rather than from individual files so refactors inside the
 * folder don't ripple across the app.
 */

export { closeModel, openModel, saveModel } from "./api";
export {
  extractOutline,
  type FootprintOutline,
  type FootprintSource,
} from "./footprint";
export { extractMeshes, type MeshExtract } from "./meshes";
export { extractSpaces, type SpaceExtract } from "./spaces";
export {
  type ActiveCoordinateOperation,
  checkCorenet,
  type CorenetCheck,
  type CorenetCheckId,
  type CorenetCheckResult,
  type CorenetFixError,
  type CorenetFixPlan,
  type CorenetFixPlanOutcome,
  fixCorenetSitePlacement,
  planCorenetSitePlacementFix,
  type SitePose,
  type SitePlacementFixError,
  type SitePlacementFixOutcome,
  type SitePlacementFixSummary,
  type ExistingGeoref,
  type MapConversionStatus,
  type RawMapConversion,
  type RawProjectedCrs,
  type RawRigidOperation,
  type RawSourceCrs,
  type SiteReferenceSync,
  writeMapConversion,
} from "./georef";
export {
  type IfcMetadata,
  type RawAxis2Placement,
  type RawGeometricRepresentationContext,
  type RawPostalAddress,
  type RawSite,
  readMetadata,
} from "./metadata";
export { zeroSitePlacementLocation } from "./repair";
export { type IfcSchema } from "./schema";
