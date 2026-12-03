import { isValidLatLon } from "#lib/validators";
import type { MapOverlaySignals } from "#state/georef-status/types";

export type FrameTarget =
  | {
      kind: "bounds";
      southWest: [number, number];
      northEast: [number, number];
    }
  | { kind: "center"; center: [number, number] };

/**
 * What the camera frames: the footprint bounds when there is a footprint,
 * else the precise (MapConversion) anchor, else the IfcSite reference.
 * Footprint points are [lng, lat].
 */
export function frameTarget(signals: MapOverlaySignals): FrameTarget | null {
  const validFootprint =
    signals.footprint?.filter(([lon, lat]) => isValidLatLon({ lat, lon })) ??
    [];

  if (validFootprint.length >= 3) {
    const lons = validFootprint.map(([lon]) => lon);
    const lats = validFootprint.map(([, lat]) => lat);
    return {
      kind: "bounds",
      southWest: [Math.min(...lons), Math.min(...lats)],
      northEast: [Math.max(...lons), Math.max(...lats)],
    };
  }

  const single = signals.mapConversion ?? signals.siteReference;
  if (
    single &&
    isValidLatLon({ lat: single.latitude, lon: single.longitude })
  ) {
    return { kind: "center", center: [single.longitude, single.latitude] };
  }
  return null;
}
