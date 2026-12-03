// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * App-specific visual tokens plus the derived MapLibre `StyleSpecification`.
 * Basemap definitions live in `./layers/` — `buildStyle` here just
 * assembles them into the shape MapLibre wants at startup.
 */

import type {
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from "maplibre-gl";
import {
  type BasemapId,
  DEFAULT_BASEMAP_ID,
  STYLE_BASEMAPS,
  TERRAIN,
} from "./layers/registry";

/** Map colours are Tailwind v4 values (theme.css oklch → sRGB hex, since
 *  MapLibre paint takes hex); a unit test recomputes them from theme.css.
 *  ACCENT_COLOR = the app accent (teal-700), same as CSS `accent-700`. */
export const ACCENT_COLOR = "#00786f";

export const FOOTPRINT_SOURCE_ID = "ifc-footprint";
export const FOOTPRINT_FILL_LAYER_ID = "ifc-footprint-fill";
export const FOOTPRINT_LINE_LAYER_ID = "ifc-footprint-line";

export const SPACES_SOURCE_ID = "ifc-spaces";
export const SPACES_FILL_LAYER_ID = "ifc-spaces-fill";
export const SPACES_LINE_LAYER_ID = "ifc-spaces-line";
export const SPACES_COLOR = "#155dfc"; // blue-600

export const AXES_SOURCE_ID = "ifc-axes";
export const AXES_LINE_LAYER_ID = "ifc-axes-line";
export const IFC_X_AXIS_COLOR = "#e7000b"; // red-600
export const IFC_Y_AXIS_COLOR = "#00a63e"; // green-600
export const NORTH_AXIS_COLOR = "#1447e6"; // blue-700

export const RESIDUALS_SOURCE_ID = "helmert-residuals";
export const RESIDUALS_FIT_LAYER_ID = "helmert-residuals-fit";
export const RESIDUAL_FIT_COLOR = ACCENT_COLOR;

/** "Lots" layer lines + lot-number labels:
 *  slate-600 / slate-700 by day, neutral-300 / neutral-200 at night, halo
 *  white / neutral-900 at 90 %. */
export const LOT_COLOURS = {
  light: { line: "#45556c", lineOpacity: 0.6, label: "#314158", halo: "#ffffff", haloOpacity: 1 },
  dark: { line: "#d4d4d4", lineOpacity: 0.5, label: "#e5e5e5", halo: "#171717", haloOpacity: 0.9 },
} as const;

/** Glyphs for the only text layer (lot numbers): OpenFreeMap's public fonts
 *  (CORS *, checked 2026-12-03). The basemaps are raster, so nothing else
 *  draws text and nothing else changes. */
export const MAP_GLYPHS_URL =
  "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

/** Narrow `LayerSpecification` to layers that carry a source reference. */
function sourceIdOf(layer: LayerSpecification): string {
  if ("source" in layer && typeof layer.source === "string") {
    return layer.source;
  }
  throw new Error(
    `Registry layer '${layer.id}' has no string source — basemaps must reference a source by id.`,
  );
}

/** The startup style, with `visibleBasemapId` shown and every other basemap
 *  hidden. */
export function buildStyle(visibleBasemapId: BasemapId): StyleSpecification {
  const sources: Record<string, SourceSpecification> = {
    [TERRAIN.sourceId]: TERRAIN.source,
  };
  const layers: Array<LayerSpecification> = [];

  for (const basemap of STYLE_BASEMAPS) {
    sources[sourceIdOf(basemap.layer)] = basemap.source;
    layers.push(
      basemap.id === visibleBasemapId
        ? basemap.layer
        : { ...basemap.layer, layout: { visibility: "none" } },
    );
  }

  // Terrain is intentionally NOT set here. It's only needed in the 3D view
  // (drape + `queryTerrainElevation` for model placement), and enabling it in
  // the flat 2D view triggers a MapLibre bug: after a programmatic camera jump
  // (e.g. framing a loaded model) the terrain render-to-texture pass leaves the
  // basemap raster unpainted until the user pans/zooms. So `useThreeDLayer`
  // toggles terrain on entering 3D via `setTerrain(TERRAIN_CONFIG)` and clears
  // it on returning to 2D. The DEM source still lives in `sources` so
  // `setTerrain` can reference it by id.
  return {
    version: 8,
    glyphs: MAP_GLYPHS_URL,
    sources,
    layers,
  };
}

/** Terrain config applied via `map.setTerrain` in 3D view (see above). */
export const TERRAIN_CONFIG = {
  source: TERRAIN.sourceId,
  exaggeration: 1,
} as const;

/** The light-theme startup style (tests read it). */
export const STYLE: StyleSpecification = buildStyle(DEFAULT_BASEMAP_ID);
