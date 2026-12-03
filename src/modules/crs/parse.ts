// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/** SVY21 / Singapore TM. */
const SVY21_EPSG = 3414;

/**
 * Pulls the EPSG code out of an IfcProjectedCRS name: "EPSG:28992",
 * "epsg:4326", "urn:ogc:def:crs:EPSG::3414", or just "28992". A name
 * containing "SVY21" is EPSG:3414 — CORENET X georeferencing checks read
 * it the same way, and Revit exports write
 * "SVY21 / Singapore TM". Any other name → null: a number inside a name
 * ("ETRS89 / UTM zone 31N", "SVY21") is not an EPSG code.
 */
export function parseEpsgCode(name: string | null | undefined): number | null {
  if (!name) {
    return null;
  }
  const captured =
    /epsg\D{0,3}(\d+)/i.exec(name)?.[1] ?? /^\s*(\d+)\s*$/.exec(name)?.[1];
  if (captured !== undefined) {
    const n = Number.parseInt(captured, 10);
    return Number.isFinite(n) ? n : null;
  }
  return /svy\s*21/i.test(name) ? SVY21_EPSG : null;
}
