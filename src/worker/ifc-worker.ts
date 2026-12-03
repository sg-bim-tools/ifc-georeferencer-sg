// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import * as Comlink from "comlink";
import { setLogSink } from "#lib/log";
import {
  checkCorenet,
  closeModel,
  extractMeshes,
  extractOutline,
  extractSpaces,
  fixCorenetSitePlacement,
  openModel,
  planCorenetSitePlacementFix,
  readMetadata,
  saveModel,
  writeMapConversion,
  zeroSitePlacementLocation,
} from "#modules/ifc/worker";

/**
 * The Comlink-exposed API surface for the IFC worker. The main thread
 * imports this Worker via `?worker` and wraps it with Comlink.wrap to
 * call these functions as if they were local async functions.
 *
 * `setLogSink` lets the main thread register a Comlink-proxied callback so
 * `emitLog` calls inside this worker forward into the main-thread log
 * store instead of accumulating in an isolated worker-local list.
 */
const api = {
  openModel,
  readMetadata,
  /** The outline + its source (SITEBOUNDARY / SITECOVERAGE / hull). */
  extractFootprint: extractOutline,
  extractMeshes,
  extractSpaces,
  writeMapConversion,
  zeroSitePlacementLocation,
  checkCorenet,
  fixCorenetSitePlacement,
  planCorenetSitePlacementFix,
  saveModel,
  closeModel,
  setLogSink,
};

export type IfcWorkerApi = typeof api;

Comlink.expose(api);
