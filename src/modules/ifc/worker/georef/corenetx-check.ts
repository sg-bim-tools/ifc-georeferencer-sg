/* eslint-disable @typescript-eslint/no-explicit-any,
                  @typescript-eslint/no-unsafe-assignment,
                  @typescript-eslint/no-unsafe-member-access
*/

import {
  type IfcAPI,
  IFCGEOGRAPHICELEMENT,
  IFCLOCALPLACEMENT,
  IFCPROJECTEDCRS,
  IFCSITE,
} from "web-ifc";
import { isSvy21CrsName } from "../../corenet-form";
import { deriveIfcMetresPerUnit } from "../metadata";
import { expressIDOf, findPrimarySiteId, rawValue } from "../shared";

/**
 * CORENET X (IFC-SG) georeferencing check. Read-only.
 *
 * Rules follow a reference CORENET X georeferencing checker, plus a
 * single-site rule. CORENET X reads the real-world SVY21 position
 * from IfcSite.ObjectPlacement, so IfcMapConversion is deliberately ignored.
 * Where we differ from the reference: we read the primary IfcSite (the one
 * aggregated under IfcProject), not the first one; and site-in-sg passes on
 * the IfcSite placement only, never on the SITEBOUNDARY.
 */

export type CorenetCheckId =
  "single-site" | "crs-svy21" | "siteboundary" | "site-in-sg";

export interface CorenetCheck {
  id: CorenetCheckId;
  pass: boolean;
  value: string;
}

export interface CorenetCheckResult {
  status: "pass" | "fail" | "na";
  checks: Array<CorenetCheck>;
  /** The SITEBOUNDARY's absolute placement is in SG (geometry already at SVY21). */
  boundaryInSg: boolean;
}

// SVY21 Singapore range, metres (from the reference).
export const SG_E_MIN = 0;
export const SG_E_MAX = 56_000;
export const SG_N_MIN = 15_000;
export const SG_N_MAX = 60_000;

type Vec3 = [number, number, number];

/** SVY21 E/N (metres) inside the Singapore range. */
export function inSg(easting: number, northing: number): boolean {
  return (
    easting >= SG_E_MIN &&
    easting <= SG_E_MAX &&
    northing >= SG_N_MIN &&
    northing <= SG_N_MAX
  );
}

export { isSvy21CrsName } from "../../corenet-form";

export function checkCorenetGeoref(
  ifcAPI: IfcAPI,
  modelID: number,
): CorenetCheckResult {
  const toMetres = deriveIfcMetresPerUnit(ifcAPI, modelID);
  const siteCount = ifcAPI.GetLineIDsWithType(modelID, IFCSITE).size();
  const siteID = findPrimarySiteId(ifcAPI, modelID);
  const site = siteID == null ? null : ifcAPI.GetLine(modelID, siteID, false);

  const siteXY = site
    ? readSiteLocation(ifcAPI, modelID, site, toMetres)
    : null;
  const crsNames = projectedCrsNames(ifcAPI, modelID);
  const crsIsSvy21 = crsNames.some((name) => isSvy21CrsName(name));
  const otherCrsName = crsNames.find((name) => name.trim() !== "");
  const boundary = readSiteBoundary(ifcAPI, modelID, toMetres);

  const siteInSg = siteXY != null && inSg(siteXY[0], siteXY[1]);
  const boundaryInSg =
    boundary.xy != null && inSg(boundary.xy[0], boundary.xy[1]);
  const latitude = site ? dmsDegrees(site.RefLatitude) : null;
  const longitude = site ? dmsDegrees(site.RefLongitude) : null;
  const latLonInSg =
    latitude != null &&
    longitude != null &&
    latitude >= 1.1 &&
    latitude <= 1.55 &&
    longitude >= 103.5 &&
    longitude <= 104.1;
  const isSg = latLonInSg || siteInSg || crsIsSvy21 || boundaryInSg;

  const checks: Array<CorenetCheck> = [
    {
      id: "single-site",
      pass: siteCount === 1,
      value: `${siteCount} IfcSite${siteCount === 1 ? "" : "s"}`,
    },
    {
      id: "crs-svy21",
      pass: crsIsSvy21,
      value: crsIsSvy21
        ? "SVY21 / EPSG:3414"
        : (otherCrsName ?? "Not declared"),
    },
    {
      id: "siteboundary",
      pass: boundary.found,
      value: boundary.found ? "Found" : "Missing",
    },
    {
      id: "site-in-sg",
      // IfcSite placement only: a SITEBOUNDARY in SG does not count.
      pass: siteInSg,
      value: coordinateValue(siteXY, siteInSg, boundary.xy, boundaryInSg),
    },
  ];

  if (!isSg) {
    return { status: "na", checks, boundaryInSg };
  }
  return {
    status: checks.every((check) => check.pass) ? "pass" : "fail",
    checks,
    boundaryInSg,
  };
}

/**
 * Display text for site-in-sg. When only the SITEBOUNDARY is in SG, it says
 * where the IfcSite is first (that is what fails), then the SITEBOUNDARY.
 */
function coordinateValue(
  site: Vec3 | null,
  siteInSg: boolean,
  boundary: Vec3 | null,
  boundaryInSg: boolean,
): string {
  const format = (label: string, xy: Vec3, suffix: string) =>
    `${label} E ${xy[0].toFixed(3)} m, N ${xy[1].toFixed(3)} m${suffix}`;
  if (site && siteInSg) {
    return format("IfcSite", site, "");
  }
  const siteOffOrigin = site != null && (site[0] !== 0 || site[1] !== 0);
  if (boundary && boundaryInSg) {
    let siteText = "IfcSite has no placement";
    if (site) {
      siteText = siteOffOrigin
        ? format("IfcSite", site, " (outside SG)")
        : "IfcSite at origin";
    }
    return `${siteText}; ${format("SITEBOUNDARY", boundary, "")}`;
  }
  if (site && siteOffOrigin) {
    return format("IfcSite", site, " (outside SG)");
  }
  if (boundary) {
    return format("SITEBOUNDARY", boundary, " (outside SG)");
  }
  return "Model at origin";
}

/** IfcSite.ObjectPlacement.RelativePlacement.Location in metres (not composed). */
function readSiteLocation(
  ifcAPI: IfcAPI,
  modelID: number,
  site: any,
  toMetres: number,
): Vec3 | null {
  try {
    const placementID = expressIDOf(site.ObjectPlacement);
    if (
      placementID == null ||
      ifcAPI.GetLineType(modelID, placementID) !== IFCLOCALPLACEMENT
    ) {
      return null;
    }
    const placement = ifcAPI.GetLine(modelID, placementID, false);
    const relativeID = expressIDOf(placement.RelativePlacement);
    if (relativeID == null) {
      return null;
    }
    const pose = readAxis2Placement(ifcAPI, modelID, relativeID);
    return pose.origin.map((v) => v * toMetres) as Vec3;
  } catch {
    return null;
  }
}

function projectedCrsNames(ifcAPI: IfcAPI, modelID: number): Array<string> {
  const names: Array<string> = [];
  try {
    const ids = ifcAPI.GetLineIDsWithType(modelID, IFCPROJECTEDCRS);
    for (let index = 0; index < ids.size(); index++) {
      const line = ifcAPI.GetLine(modelID, ids.get(index), false);
      names.push(String(rawValue(line?.Name) ?? ""));
    }
  } catch {
    // IFC2X3 has no IfcProjectedCRS.
  }
  return names;
}

/**
 * First IfcGeographicElement with ObjectType SITEBOUNDARY, and its absolute
 * (composed) placement in metres. Like the reference, only the first one
 * found counts.
 */
export function readSiteBoundary(
  ifcAPI: IfcAPI,
  modelID: number,
  toMetres: number,
): { found: boolean; xy: Vec3 | null } {
  let ids;
  try {
    ids = ifcAPI.GetLineIDsWithType(modelID, IFCGEOGRAPHICELEMENT);
  } catch {
    return { found: false, xy: null };
  }
  for (let index = 0; index < ids.size(); index++) {
    const element = ifcAPI.GetLine(modelID, ids.get(index), false);
    const objectType = String(rawValue(element?.ObjectType) ?? "");
    if (objectType.toUpperCase() !== "SITEBOUNDARY") {
      continue;
    }
    try {
      const placementID = expressIDOf(element.ObjectPlacement);
      if (placementID == null) {
        return { found: true, xy: null };
      }
      const origin = absoluteOrigin(ifcAPI, modelID, placementID);
      return { found: true, xy: origin.map((v) => v * toMetres) as Vec3 };
    } catch {
      return { found: true, xy: null };
    }
  }
  return { found: false, xy: null };
}

interface Pose {
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

/** Absolute origin of an IfcLocalPlacement chain, in project units. */
export function absoluteOrigin(
  ifcAPI: IfcAPI,
  modelID: number,
  placementID: number,
): Vec3 {
  let point: Vec3 = [0, 0, 0];
  let current: number | null = placementID;
  const seen = new Set<number>();
  while (current != null) {
    if (
      seen.has(current) ||
      ifcAPI.GetLineType(modelID, current) !== IFCLOCALPLACEMENT
    ) {
      throw new Error(`Unsupported placement #${current}`);
    }
    seen.add(current);
    const placement = ifcAPI.GetLine(modelID, current, false);
    const relativeID = expressIDOf(placement.RelativePlacement);
    if (relativeID == null) {
      throw new Error(`IfcLocalPlacement #${current} has no RelativePlacement`);
    }
    const { origin, x, y, z } = readAxis2Placement(ifcAPI, modelID, relativeID);
    const [px, py, pz] = point;
    point = [
      origin[0] + x[0] * px + y[0] * py + z[0] * pz,
      origin[1] + x[1] * px + y[1] * py + z[1] * pz,
      origin[2] + x[2] * px + y[2] * py + z[2] * pz,
    ];
    current = expressIDOf(placement.PlacementRelTo);
  }
  return point;
}

/**
 * IfcAxis2Placement3D / 2D → pose. IFC rule: x is RefDirection made
 * perpendicular to Axis; defaults Axis (0,0,1), RefDirection (1,0,0).
 */
export function readAxis2Placement(
  ifcAPI: IfcAPI,
  modelID: number,
  id: number,
): Pose {
  const line = ifcAPI.GetLine(modelID, id, false);
  const origin = readTriple(ifcAPI, modelID, line.Location, [0, 0, 0]);
  const z = normalize(readTriple(ifcAPI, modelID, line.Axis, [0, 0, 1]));
  const reference = readTriple(ifcAPI, modelID, line.RefDirection, [1, 0, 0]);
  const along = dot(reference, z);
  const x = normalize([
    reference[0] - along * z[0],
    reference[1] - along * z[1],
    reference[2] - along * z[2],
  ]);
  return { origin, x, y: cross(z, x), z };
}

/** IfcCartesianPoint / IfcDirection handle → 3 numbers (2D padded with 0). */
export function readTriple(
  ifcAPI: IfcAPI,
  modelID: number,
  handle: unknown,
  fallback: Vec3,
): Vec3 {
  const id = expressIDOf(handle);
  if (id == null) {
    return fallback;
  }
  const line = ifcAPI.GetLine(modelID, id, false);
  const list: Array<unknown> = line.Coordinates ?? line.DirectionRatios ?? [];
  const values = list.map((item) => Number(rawValue(item)));
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
}

/** IfcCompoundPlaneAngleMeasure → degrees, the reference's formula (d + m/60 + s/3600). */
function dmsDegrees(measure: unknown): number | null {
  const parts: unknown = rawValue(measure);
  if (!Array.isArray(parts) || parts.length < 3) {
    return null;
  }
  const [d = 0, m = 0, s = 0] = parts.map((part) => Number(rawValue(part)));
  return d + m / 60 + s / 3600;
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}
