// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/* eslint-disable @typescript-eslint/no-explicit-any,
                  @typescript-eslint/no-unsafe-assignment,
                  @typescript-eslint/no-unsafe-member-access
*/

import { polygonArea, polygonHull } from "d3-polygon";
import {
  type IfcAPI,
  IFCBUILDINGELEMENTPROXY,
  IFCBUILDINGSTOREY,
  IFCGEOGRAPHICELEMENT,
  IFCSPACE,
} from "web-ifc";
import { emitLog } from "#lib/log";
import { getApi } from "./api";
import { meshKeeper } from "./meshes";
import { deriveIfcMetresPerUnit } from "./metadata";
import { planOutline } from "./plan-outline";
import {
  streamPlacedGeometries,
  streamPlacedGeometriesOfIds,
  transformPositionToIfcFrame,
} from "./placed-geometries";
import { absoluteOrigin } from "./georef/corenetx-check";
import { expressIDOf, rawValue } from "./shared";

interface Storey {
  elevationM: number;
  name: string;
}

/**
 * MiniBIM-style "Referentie-object" proxies are tiny markers at the survey /
 * CRS origin and would drag the convex hull far beyond the actual building.
 */
function findReferencePointIds(ifcAPI: IfcAPI, modelID: number): Set<number> {
  const ids = new Set<number>();
  const proxyIds = ifcAPI.GetLineIDsWithType(modelID, IFCBUILDINGELEMENTPROXY);
  for (let index = 0; index < proxyIds.size(); index++) {
    const id = proxyIds.get(index);
    const proxy = ifcAPI.GetLine(modelID, id, false);
    if (proxy?.ObjectType?.value === "Referentie-object") {
      ids.add(id);
    }
  }
  return ids;
}

/**
 * Ground floor = storey with the smallest non-negative elevation. Returns
 * null for infrastructure schemas (IfcBridge, IfcRoad, …) which have no
 * IfcBuildingStorey, and for storey-less buildings.
 *
 * Elevation is relative to the storey's parent frame, but the meshes are in
 * the absolute IFC frame, so the parent placement's absolute Z is added.
 * It is 0 for most files; a CORENET X fixed file (or a Revit
 * shared-coordinates export) puts the SVY21 height on the IfcSite
 * placement, and without it every mesh falls outside the slice band.
 */
function findGroundStorey(
  ifcAPI: IfcAPI,
  modelID: number,
  ifcMetresPerUnit: number,
): Storey | null {
  const ids = ifcAPI.GetLineIDsWithType(modelID, IFCBUILDINGSTOREY);
  let best: Storey | null = null;
  for (let index = 0; index < ids.size(); index++) {
    const storey = ifcAPI.GetLine(modelID, ids.get(index), false);
    const elevation = Number(rawValue(storey?.Elevation));
    if (!Number.isFinite(elevation) || elevation < 0) {
      continue;
    }
    const elevationM =
      (elevation + parentFrameZ(ifcAPI, modelID, storey)) * ifcMetresPerUnit;
    if (best === null || elevationM < best.elevationM) {
      best = { elevationM, name: String(rawValue(storey?.Name) ?? "") };
    }
  }
  return best;
}

/** Absolute Z (project units) of the frame a product's placement is relative to. */
function parentFrameZ(ifcAPI: IfcAPI, modelID: number, product: any): number {
  try {
    const placementID = expressIDOf(product?.ObjectPlacement);
    if (placementID == null) {
      return 0;
    }
    const placement = ifcAPI.GetLine(modelID, placementID, false);
    const parentID = expressIDOf(placement?.PlacementRelTo);
    return parentID == null ? 0 : absoluteOrigin(ifcAPI, modelID, parentID)[2];
  } catch {
    return 0;
  }
}

type Ring = Array<{ x: number; y: number }>;

/**
 * IFC-SG outline sources, in priority order (user decision 2026-12-03).
 * Encodings as in a real Revit R23 export: SITEBOUNDARY is an
 * IfcGeographicElement, SITE COVERAGE an IfcSpace, both by ObjectType.
 */
const SG_OUTLINE_SOURCES = [
  { type: IFCGEOGRAPHICELEMENT, objectType: "SITEBOUNDARY" },
  { type: IFCSPACE, objectType: "SITECOVERAGE" },
] as const;

/** Where the outline came from (priority order). */
export type FootprintSource = "SITEBOUNDARY" | "SITECOVERAGE" | "hull";

export interface FootprintOutline {
  ring: Ring;
  source: FootprintSource;
  /** SITEBOUNDARY elements in the model (the largest is the ring). */
  count: number;
}

/**
 * The model's outline in local IFC metres: the SITEBOUNDARY's real plan
 * outline, else the SITECOVERAGE space's, else the ground-floor convex hull
 * (`groundFloorHull`), with its source and the SITEBOUNDARY count. Null
 * when none can be built.
 */
export async function extractOutline(
  modelID: number,
): Promise<FootprintOutline | null> {
  const ifcAPI = await getApi();
  let count = 0;
  for (const { type, objectType } of SG_OUTLINE_SOURCES) {
    const ids = idsWithObjectType(ifcAPI, modelID, type, objectType);
    if (objectType === "SITEBOUNDARY") {
      count = ids.size;
    }
    if (ids.size === 0) {
      continue;
    }
    const ring = await largestPlanOutline(modelID, ids);
    emitLog({
      source: "worker",
      level: ring ? "info" : "warn",
      message: ring
        ? `Footprint: ${objectType} outline (${ring.length} corners)`
        : `Footprint: ${objectType} has no usable plan outline — trying the next source`,
    });
    if (ring) {
      return { ring, source: objectType, count };
    }
  }
  const hull = await groundFloorHull(modelID);
  return hull ? { ring: hull, source: "hull", count } : null;
}

/** The outline ring only (`extractOutline` without its source). */
export async function extractFootprint(modelID: number): Promise<Ring | null> {
  const outline = await extractOutline(modelID);
  return outline?.ring ?? null;
}

/** Elements of `type` whose ObjectType, uppercased, is `objectType`. */
function idsWithObjectType(
  ifcAPI: IfcAPI,
  modelID: number,
  type: number,
  objectType: string,
): Set<number> {
  const ids = new Set<number>();
  try {
    const lineIds = ifcAPI.GetLineIDsWithType(modelID, type);
    for (let index = 0; index < lineIds.size(); index++) {
      const id = lineIds.get(index);
      const line = ifcAPI.GetLine(modelID, id, false);
      if (
        String(rawValue(line?.ObjectType) ?? "").toUpperCase() === objectType
      ) {
        ids.add(id);
      }
    }
  } catch {
    // Type not in this schema (IFC2X3 has no IfcGeographicElement).
  }
  return ids;
}

/** The largest plan outline among the elements `ids` of `type`. */
async function largestPlanOutline(
  modelID: number,
  ids: Set<number>,
): Promise<Ring | null> {
  const trianglesById = new Map<number, Array<number>>();
  const corner = new Float64Array(3);
  // Only these elements are tessellated (StreamAllMeshes would skip
  // IfcSpace; a typed stream would tessellate every space).
  await streamPlacedGeometriesOfIds(
    modelID,
    ids,
    ({ expressID, matrix, vertices, indices }) => {
      const triangles = trianglesById.get(expressID) ?? [];
      trianglesById.set(expressID, triangles);
      for (const vertex of indices) {
        const at = vertex * 6;
        transformPositionToIfcFrame(
          matrix,
          vertices[at] ?? 0,
          vertices[at + 1] ?? 0,
          vertices[at + 2] ?? 0,
          corner,
          0,
        );
        triangles.push(corner[0] ?? 0, corner[1] ?? 0, corner[2] ?? 0);
      }
    },
  );
  let best: Ring | null = null;
  let bestArea = 0;
  for (const triangles of trianglesById.values()) {
    const ring = planOutline(triangles);
    const area = ring ? Math.abs(polygonArea(ring.map((p) => [p.x, p.y]))) : 0;
    if (ring && area > bestArea) {
      best = ring;
      bestArea = area;
    }
  }
  return best;
}

/**
 * 2D convex hull of the building's ground-floor outline, in local IFC
 * coordinates. Filters meshes by Z-range overlap with a 1m-tall band sitting
 * 10cm above the ground storey — excludes basement, roof, and balconies on
 * other floors. The filter is whole-mesh, not per-vertex: vertical walls only
 * have corner vertices, so a strict per-vertex test would drop walls entirely.
 *
 * Falls back to a full-mesh hull when no IfcBuildingStorey exists. IfcSpace
 * meshes are skipped — they are virtual room volumes that would inflate the
 * hull. Returns null when fewer than 3 points contribute.
 */
async function groundFloorHull(modelID: number): Promise<Ring | null> {
  const ifcAPI = await getApi();
  const ifcMetresPerUnit = deriveIfcMetresPerUnit(ifcAPI, modelID);
  const ground = findGroundStorey(ifcAPI, modelID, ifcMetresPerUnit);
  const referencePointIds = findReferencePointIds(ifcAPI, modelID);

  // web-ifc auto-converts geometry to metres, so the slice band is in metres
  // and we compare directly to per-vertex Z without a unit factor.
  const sliceLo = ground ? ground.elevationM + 0.1 : -Infinity;
  const sliceHi = ground ? ground.elevationM + 1.1 : Infinity;

  const xy: Array<[number, number]> = [];
  // Scratch buffer reused across vertices — Float64Array preserves precision
  // (the global xy is plain JS doubles), and the out-parameter pattern keeps
  // the hot loop allocation-free.
  const ifcXyz = new Float64Array(3);
  let included = 0;
  let skipped = 0;

  const keeper = meshKeeper(modelID);
  await streamPlacedGeometries(modelID, (placed) => {
    keeper.add(placed);
    const { expressID, ifcClass, matrix, vertices } = placed;
    if (ifcClass === IFCSPACE || referencePointIds.has(expressID)) {
      return;
    }

    const start = xy.length;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let index = 0; index < vertices.length; index += 6) {
      const x = vertices[index];
      const y = vertices[index + 1];
      const z = vertices[index + 2];
      if (x === undefined || y === undefined || z === undefined) {
        continue;
      }
      transformPositionToIfcFrame(matrix, x, y, z, ifcXyz, 0);
      const ifcZ = ifcXyz[2] ?? 0;
      if (ifcZ < zMin) {
        zMin = ifcZ;
      }
      if (ifcZ > zMax) {
        zMax = ifcZ;
      }
      xy.push([ifcXyz[0] ?? 0, ifcXyz[1] ?? 0]);
    }
    if (zMax >= sliceLo && zMin <= sliceHi) {
      included += 1;
    } else {
      // Roll back: this mesh's Z range doesn't overlap the band.
      xy.length = start;
      skipped += 1;
    }
  });
  keeper.done();

  emitLog({
    source: "worker",
    level: ground ? "info" : "warn",
    message: ground
      ? `Footprint: ground floor at Z=${ground.elevationM.toFixed(2)}m${ground.name ? ` ('${ground.name}')` : ""} (${included} meshes in slice, ${skipped} excluded)`
      : `Footprint: no IfcBuildingStorey — using full-mesh hull (may include overhangs / basement)`,
  });

  if (xy.length < 3) {
    return null;
  }
  const hull = polygonHull(xy);
  return hull?.map(([x, y]) => ({ x, y })) ?? null;
}
