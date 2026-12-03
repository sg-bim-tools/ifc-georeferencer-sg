/**
 * OneMap basemaps (Singapore Land Authority). Raster XYZ, EPSG:3857.
 * Docs + terms: https://www.onemap.gov.sg/docs/maps/ (read 2026-12-02):
 * "by using our base map services, you MUST include the OneMap logo and
 * attribution". The attribution below is their exact HTML; MapLibre's
 * sanitizer keeps the <img> (it only drops <script>, on* attributes and
 * javascript:/data: URLs).
 */

import type { RasterLayerSpecification } from "maplibre-gl";
import type { BasemapDef } from "./types";

const ONEMAP_ATTRIBUTION =
  '<img src="https://www.onemap.gov.sg/web-assets/images/logo/om_logo.png" style="height:20px;width:20px;"/>&nbsp;<a href="https://www.onemap.gov.sg/" target="_blank" rel="noopener noreferrer">OneMap</a>&nbsp;&copy;&nbsp;contributors&nbsp;&#124;&nbsp;<a href="https://www.sla.gov.sg/" target="_blank" rel="noopener noreferrer">Singapore Land Authority</a>';

function oneMap(
  style: string,
  id: string,
  label: string,
  paint?: RasterLayerSpecification["paint"],
): BasemapDef {
  return {
    id,
    label,
    source: {
      type: "raster",
      tiles: [`https://www.onemap.gov.sg/maps/tiles/${style}/{z}/{x}/{y}.png`],
      tileSize: 256,
      // Tile zoom levels (OneMap's example). A 256 px source at map zoom z
      // loads tiles of zoom z + 1, so tiles show from map zoom ~10.
      minzoom: 11,
      maxzoom: 19,
      attribution: ONEMAP_ATTRIBUTION,
    },
    layer: { id, type: "raster", source: id, ...(paint && { paint }) },
  };
}

export const ONEMAP_DEFAULT = oneMap("Default", "onemap-default", "OneMap");
export const ONEMAP_GREY = oneMap("Grey", "onemap-grey", "OneMap Grey");
export const ONEMAP_LANDLOT = oneMap(
  "LandLot",
  "onemap-landlot",
  "OneMap Land lots",
);
/** Dark-theme twin of OneMap Default: shown automatically in dark mode, not
 *  listed in the basemap picker (see `effectiveBasemap` in registry.ts). */
/** Turns OneMap Night's navy into charcoal (values tuned on screen against
 *  the user's reference, 2026-12-03). */
export const ONEMAP_NIGHT_PAINT = {
  "raster-saturation": -1,
  "raster-brightness-max": 0.8,
  "raster-contrast": 0.1,
} as const;
export const ONEMAP_NIGHT = oneMap(
  "Night",
  "onemap-night",
  "OneMap Night",
  ONEMAP_NIGHT_PAINT,
);
