// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/* eslint-disable @typescript-eslint/no-unsafe-assignment,
                  @typescript-eslint/no-unsafe-member-access
*/

import { polygonHull } from "d3-polygon";
import { IFCSPACE } from "web-ifc";
import { emitLog } from "#lib/log";
import { getApi } from "./api";
import { planPolygons } from "./plan-outline";
import {
  streamPlacedGeometriesOfTypes,
  transformPositionToIfcFrame,
} from "./placed-geometries";
import { stringOrNull } from "./shared";

type Ring = Array<{ x: number; y: number }>;

/**
 * One IfcSpace's 2D outline in IFC-local metres (web-ifc auto-converts to
 * metres, see placed-geometries.ts).
 */
export interface SpaceExtract {
  expressID: number;
  /** `IfcSpace.Name` — typically the room number ("01.23"). */
  name: string | null;
  /** `IfcSpace.LongName` — typically the room description ("Kitchen"). */
  longName: string | null;
  /**
   * Real plan outline (`planPolygons`): one `[outer, ...holes]` per separate
   * piece. Falls back to the convex hull of the corners (one polygon, no
   * holes) when no outline ring can be built.
   */
  polygons: Array<Array<Ring>>;
}

/**
 * Z-band height used to keep "lowest-storey" spaces and drop upper floors.
 * Spaces on the same storey vary by slab thickness / raised-floor depth
 * (≤~0,5m); spaces on the next storey are at least typical floor-to-floor
 * (~2,7m residential, more in commercial) above. 1,5m sits comfortably
 * between, so same-storey variation survives and a half-storey mezzanine
 * is the only ambiguous case.
 *
 * Cheap-path limitation: this picks the *lowest* cluster, so a building
 * with a basement keeps the basement instead of the ground floor. Promote
 * to `IfcRelContainedInSpatialStructure → IfcBuildingStorey.Elevation`
 * when a real file hits this.
 */
const GROUND_FLOOR_BAND_M = 1.5;

export async function extractSpaces(
  modelID: number,
): Promise<Array<SpaceExtract>> {
  const ifcAPI = await getApi();

  // One IfcSpace can emit multiple PlacedGeometry callbacks; bucket their
  // triangles (9 numbers each, IFC frame). `StreamAllMeshes` would skip
  // IFCSPACE entirely (web-ifc's WASM-side default filter treats spaces as
  // non-physical), so use the typed variant.
  const trianglesByExpressID = new Map<number, Array<number>>();
  const minZByExpressID = new Map<number, number>();
  const ifcXyz = new Float64Array(3);

  await streamPlacedGeometriesOfTypes(
    modelID,
    [IFCSPACE],
    ({ expressID, matrix, vertices, indices }) => {
      let bucket = trianglesByExpressID.get(expressID);
      if (!bucket) {
        bucket = [];
        trianglesByExpressID.set(expressID, bucket);
      }
      let minZ = minZByExpressID.get(expressID) ?? Infinity;
      for (const vertex of indices) {
        const at = vertex * 6;
        transformPositionToIfcFrame(
          matrix,
          vertices[at] ?? 0,
          vertices[at + 1] ?? 0,
          vertices[at + 2] ?? 0,
          ifcXyz,
          0,
        );
        const ifcZ = ifcXyz[2] ?? 0;
        bucket.push(ifcXyz[0] ?? 0, ifcXyz[1] ?? 0, ifcZ);
        if (ifcZ < minZ) {
          minZ = ifcZ;
        }
      }
      minZByExpressID.set(expressID, minZ);
    },
  );

  let groundMinZ = Infinity;
  for (const z of minZByExpressID.values()) {
    if (z < groundMinZ) {
      groundMinZ = z;
    }
  }
  const cutoffZ = groundMinZ + GROUND_FLOOR_BAND_M;

  const out: Array<SpaceExtract> = [];
  let droppedCount = 0;
  for (const [expressID, triangles] of trianglesByExpressID) {
    if (triangles.length < 9) {
      continue;
    }
    const minZ = minZByExpressID.get(expressID) ?? Infinity;
    if (minZ > cutoffZ) {
      droppedCount += 1;
      continue;
    }
    const polygons = planPolygons(triangles);
    if (polygons.length === 0) {
      const hull = convexHull(triangles);
      if (!hull) {
        continue;
      }
      polygons.push([hull]);
    }
    const entity = ifcAPI.GetLine(modelID, expressID, false);
    const name = stringOrNull(entity?.Name);
    const longName = stringOrNull(entity?.LongName);
    out.push({ expressID, name, longName, polygons });
  }

  const droppedSuffix =
    droppedCount > 0 ? ` (skipped ${droppedCount} on upper storeys)` : "";
  emitLog({
    source: "worker",
    level: "info",
    message: `Extracted ${out.length} IfcSpace footprint${out.length === 1 ? "" : "s"}${droppedSuffix}`,
  });

  return out;
}

/** Convex hull of the triangle corners in plan; null below 3 corners. */
function convexHull(triangles: ReadonlyArray<number>): Ring | null {
  const points: Array<[number, number]> = [];
  for (let index = 0; index + 2 < triangles.length; index += 3) {
    points.push([triangles[index] ?? 0, triangles[index + 1] ?? 0]);
  }
  const hull = polygonHull(points);
  return hull && hull.length >= 3 ? hull.map(([x, y]) => ({ x, y })) : null;
}
