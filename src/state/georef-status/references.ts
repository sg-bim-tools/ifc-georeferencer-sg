// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { type CrsDef, type LngLat, projectLocalToWgs84 } from "#modules/crs";
import type { HelmertParams, XYZ } from "#modules/helmert/solve";
import { siteFormOrigin } from "#modules/ifc/corenet-form";
import type { IfcMetadata } from "#modules/ifc/worker";
import type { MapReferences } from "./types";

function deriveMapConversion(
  local: XYZ,
  parameters: HelmertParams,
  activeCrs: CrsDef,
): LngLat | null {
  const result = projectLocalToWgs84(local, parameters, activeCrs);

  return result.isOk() ? result.value : null;
}

function isWithinBboxLoose(
  longitude: number,
  latitude: number,
  def: CrsDef,
): boolean {
  if (!def.bbox) {
    return true;
  }

  const [north, west, south, east] = def.bbox;
  const slack = 0.5;

  return (
    longitude >= west - slack &&
    longitude <= east + slack &&
    latitude >= south - slack &&
    latitude <= north + slack
  );
}

/**
 * WGS84 anchors for the map: where the IFC origin lands under the current
 * Helmert (`mapConversion`), and the IfcSite RefLat/RefLon if present and
 * inside the active CRS bbox (`siteReference`). Pure helper called from
 * the view derivation *and* event handlers (which build "next" references
 * from a freshly-edited Helmert before dispatching).
 */
export function deriveMapReferences(
  metadata: IfcMetadata,
  parameters: HelmertParams | null,
  activeCrs: CrsDef | null,
): MapReferences {
  // The marker sits where the transform puts the local origin — except in
  // CORENET X form, where the transform is zero and the IfcSite placement
  // holds the position: then it marks the IfcSite (not SVY21 (0, 0)).
  const site = siteFormOrigin(metadata);
  const markerLocal = site
    ? { x: site.x, y: site.y, z: site.z }
    : { x: 0, y: 0, z: 0 };
  const mapConversion =
    parameters && activeCrs
      ? deriveMapConversion(markerLocal, parameters, activeCrs)
      : null;

  const reference = metadata.siteReference;

  if (!reference) {
    return { mapConversion, siteReference: null, siteOutsideBbox: false };
  }

  if (!activeCrs) {
    return {
      mapConversion,
      siteReference: {
        latitude: reference.latitude,
        longitude: reference.longitude,
      },
      siteOutsideBbox: false,
    };
  }

  if (!isWithinBboxLoose(reference.longitude, reference.latitude, activeCrs)) {
    return { mapConversion, siteReference: null, siteOutsideBbox: true };
  }

  return {
    mapConversion,
    siteReference: {
      latitude: reference.latitude,
      longitude: reference.longitude,
    },
    siteOutsideBbox: false,
  };
}

/**
 * Pick the entity name to render on the coordinate-operation map marker.
 * Tracks `activeCoordinateOperation`: when IfcRigidOperation drives the
 * anchor, the marker reads "IfcRigidOperation" rather than the misleading
 * "IfcMapConversion". For MapConversion-driven and IFC2X3 paths we prefer
 * the actual entity name (handles IfcMapConversionScaled) and fall back to
 * the schema-default ePset / native label. In CORENET X form the marker is
 * on the IfcSite placement (see `deriveMapReferences`).
 */
export function deriveCoordinateOperationLabel(metadata: IfcMetadata): string {
  if (siteFormOrigin(metadata)) {
    return "IfcSite placement";
  }

  if (metadata.activeCoordinateOperation === "rigid-operation") {
    return "IfcRigidOperation";
  }

  if (metadata.rawMapConversion?.entityName) {
    return metadata.rawMapConversion.entityName;
  }

  return metadata.schema === "IFC2X3"
    ? "ePSet_MapConversion"
    : "IfcMapConversion";
}
