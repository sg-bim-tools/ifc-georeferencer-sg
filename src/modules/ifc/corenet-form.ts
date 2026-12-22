/**
 * The CORENET X form of a model, shared by the worker reader, the view and
 * the facade (no web-ifc, no proj4 here).
 *
 * CORENET X form = IfcMapConversion with E = N = 0 and XAxis (1, 0), an
 * SVY21 CRS, and the real-world position on the IfcSite placement (what Fix
 * mode writes; also a Revit shared-coordinates export). The site origin only
 * has to be "projected-sized" (the baked-origin threshold), not inside SG:
 * a Fix that lands outside SG must still read back in this form.
 */

import type { XYZ } from "#modules/helmert/solve";

/** ~10 km. A local origin this far out is projected coordinates baked into
 *  IfcSite.ObjectPlacement (UTM/RD/SVY21 coords are 10k–10M). */
export const BAKED_PROJECTED_THRESHOLD_M = 10_000;

/** XAxis ordinate/abscissa below this is float noise, not a rotation. */
const AXIS_NOISE = 1e-9;

/** Same test as the reference: uppercased Name contains SVY21 or 3414. */
export function isSvy21CrsName(name: string | null): boolean {
  const upper = (name ?? "").toUpperCase();
  return upper.includes("SVY21") || upper.includes("3414");
}

/** XAxis (1, 0) up to float noise: Revit writes cos(90°) = 6.1e-17. */
export function isUnrotatedXAxis(abscissa: number, ordinate: number): boolean {
  return abscissa > 0 && Math.abs(ordinate) <= AXIS_NOISE * abscissa;
}

export function isCorenetSiteForm(input: {
  mapConversion: {
    entityName: string;
    eastings: number;
    northings: number;
    xAxisAbscissa: number;
    xAxisOrdinate: number;
  } | null;
  crsName: string | null;
  siteOrigin: XYZ | null;
}): boolean {
  const { mapConversion: mc, crsName, siteOrigin } = input;
  return (
    mc?.entityName === "IfcMapConversion" &&
    mc.eastings === 0 &&
    mc.northings === 0 &&
    isUnrotatedXAxis(mc.xAxisAbscissa, mc.xAxisOrdinate) &&
    isSvy21CrsName(crsName) &&
    siteOrigin !== null &&
    Math.hypot(siteOrigin.x, siteOrigin.y) >= BAKED_PROJECTED_THRESHOLD_M
  );
}

/** IfcSite origin (metres) and placement rotation (radians, CCW from grid east). */
export interface SiteFormOrigin extends XYZ {
  rotation: number;
}

/**
 * The IfcSite origin when the model reads in CORENET X form, else null. In
 * that form the IfcMapConversion transform is zero, so anything placed
 * "at the anchor" (map marker, axes, the Anchor / Rotation cards) belongs
 * here instead of at SVY21 (0, 0).
 */
export function siteFormOrigin(metadata: {
  mapConversionStatus: string;
  rawMapConversion: Parameters<typeof isCorenetSiteForm>[0]["mapConversion"];
  rawProjectedCrs: { name: string | null } | null;
  localOrigin: XYZ | null;
  rawSite: {
    placement: { refDirection: [number, number, number] | null } | null;
  } | null;
}): SiteFormOrigin | null {
  const { localOrigin } = metadata;
  if (
    metadata.mapConversionStatus !== "real" ||
    !localOrigin ||
    !isCorenetSiteForm({
      mapConversion: metadata.rawMapConversion,
      crsName: metadata.rawProjectedCrs?.name ?? null,
      siteOrigin: localOrigin,
    })
  ) {
    return null;
  }
  const reference = metadata.rawSite?.placement?.refDirection;
  return {
    ...localOrigin,
    rotation: reference ? Math.atan2(reference[1], reference[0]) : 0,
  };
}

// SVY21 Singapore range, metres (from the reference).
export const SG_E_MIN = 0;
export const SG_E_MAX = 56_000;
export const SG_N_MIN = 15_000;
export const SG_N_MAX = 60_000;

/** SVY21 E/N (metres) inside the Singapore range. */
export function inSg(easting: number, northing: number): boolean {
  return (
    easting >= SG_E_MIN &&
    easting <= SG_E_MAX &&
    northing >= SG_N_MIN &&
    northing <= SG_N_MAX
  );
}
