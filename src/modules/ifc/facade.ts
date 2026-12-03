// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { Result } from "neverthrow";
import type { HelmertParams } from "#modules/helmert/solve";
import type {
  CorenetCheckResult,
  CorenetFixError,
  CorenetFixPlan,
  FootprintOutline,
  IfcMetadata,
  MeshExtract,
  SitePlacementFixSummary,
  SitePlacementFixError,
  SiteReferenceSync,
  SpaceExtract,
} from "#modules/ifc/worker";

/**
 * Backend-agnostic interface for IFC file operations. The UI calls
 * these methods without knowing whether the backend is web-ifc,
 * IfcOpenShell via Pyodide, or something else.
 *
 * Stateful: at most one model is "open" at a time. Calling `open()`
 * again implicitly closes the previous model.
 */
export interface IfcFacade {
  /**
   * Parse an IFC file. Closes any previously opened model. The backend
   * streams chunks from the `File` on demand rather than materializing
   * the whole file in JS heap. `onProgress` receives a fraction between
   * 0 and 1 during parsing.
   */
  open(file: File, onProgress?: (fraction: number) => void): Promise<void>;
  /** Read georeferencing metadata from the currently open model. */
  readMetadata(): Promise<IfcMetadata>;
  /**
   * Extract the model's outline in local coordinates (SITEBOUNDARY, else
   * SITECOVERAGE, else the ground-floor hull), with its source and the
   * SITEBOUNDARY count.
   */
  extractFootprint(): Promise<FootprintOutline | null>;
  /** Extract triangle meshes for 3D rendering. */
  extractMeshes(): Promise<Array<MeshExtract>>;
  /**
   * Extract per-IfcSpace 2D plan outlines in local IFC metres, plus
   * Name/LongName for labelling.
   */
  extractSpaces(): Promise<Array<SpaceExtract>>;
  /**
   * Write IfcMapConversion + IfcProjectedCRS into the open model. When
   * `siteReference` is provided, IfcSite.RefLatitude/RefLongitude/
   * RefElevation are overwritten to match, keeping the two georef
   * mechanisms in sync per the Geonovum/bSI AU guidance. `verticalDatum`
   * is written into IfcProjectedCRS.VerticalDatum (or the equivalent
   * ePset property in IFC2X3); pass null to leave it unset.
   *
   * `crsMetresPerUnit` is the target CRS's axis-unit factor
   * (`CrsDef.metresPerUnit`) — resolved on the main thread because the
   * worker has no proj4. The IFC2X3 writer needs it to express Eastings/
   * Northings/OrthogonalHeight in CRS axis units (the ePsets have no
   * MapUnit mechanism to self-describe any other unit); IFC4+ writers
   * ignore it (they use the file's own IfcProjectedCRS.MapUnit).
   */
  writeMapConversion(
    epsgCode: number,
    verticalDatum: string | null,
    parameters: HelmertParams,
    siteReference: SiteReferenceSync | null,
    crsMetresPerUnit: number,
  ): Promise<void>;
  /**
   * Overwrite `IfcSite.ObjectPlacement.RelativePlacement.Location.
   * Coordinates` to `(0, 0, 0)`. Use when an exporter baked projected
   * coordinates into the site placement: pair with `writeMapConversion`
   * whose translation equals the original baked offset to preserve world
   * positions while moving the offset into the spec-correct entity.
   * Leaves placement rotation (Axis/RefDirection) untouched.
   */
  zeroSitePlacementLocation(): Promise<void>;
  /**
   * CORENET X Check mode: pass/fail for the IFC-SG georef rules (one
   * IfcSite, SVY21 CRS, SITEBOUNDARY, IfcSite placement in Singapore).
   * Read-only.
   */
  checkCorenetGeoref(): Promise<CorenetCheckResult>;
  /**
   * CORENET X Fix mode: move the IfcMapConversion offset onto the IfcSite
   * (root) placements, zero IfcMapConversion, name the CRS EPSG:3414.
   * Nothing moves in the projected CRS. Refusals leave the model unchanged;
   * a `write-failed` error (`mustReload`) means the open model may be
   * half-written and must be reloaded. Call `save()` afterwards to get the
   * fixed file.
   */
  moveGeorefToSite(): Promise<Result<SitePlacementFixSummary, CorenetFixError>>;
  /**
   * Dry run of `moveGeorefToSite`: the same validation without writing.
   * Returns the refusal Fix would give, or the exact Now → After numbers
   * for the IfcSite placement. Read-only.
   */
  planCorenetFix(): Promise<Result<CorenetFixPlan, SitePlacementFixError>>;
  /**
   * Serialize the (possibly modified) model back to an IFC file. Returned
   * as a `Blob` so the backend can stream chunks out without materializing
   * the whole output in JS heap on either side of the worker boundary.
   */
  save(): Promise<Blob>;
  /** Close the current model and free resources. */
  close(): Promise<void>;
}
