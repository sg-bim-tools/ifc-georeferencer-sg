/**
 * "Buildings": grey 3D massing of the buildings around the model.
 *
 * Main source: Overture Maps buildings, a PMTiles file hosted by Overture
 * (read through the `pmtiles://` protocol, registered in
 * hooks/use-context-buildings.ts). Facts verified 2026-12-03: CORS `*`, range
 * requests, MVT z0–14, source-layer `building` with `height`, `num_floors`,
 * `min_height`. Old releases are removed (404/410), so the release is pinned
 * in OVERTURE_BUILDINGS_URL; `npm run check:overture` tests it is still up.
 *
 * Fallback (when Overture fails to load): OpenFreeMap vector tiles. Facts from
 * https://tiles.openfreemap.org/planet (TileJSON, read 2026-12-03):
 * source-layer `building` with `render_height`, `render_min_height` (number)
 * and `hide_3d` (boolean); maxzoom 14.
 *
 * Only on the map while the view is 3D and the toggle is on: the source is
 * added then and removed otherwise, so 2D / toggle off make no requests.
 */

import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  FilterSpecification,
  Map as MlMap,
  VectorSourceSpecification,
} from "maplibre-gl";
import type { ResolvedTheme } from "../../../lib/theme";
import { SG_MAP_BOUNDS } from "../sg-bounds";

/** The one place the Overture release is pinned (scripts/check-overture.mjs reads it). */
export const OVERTURE_BUILDINGS_URL =
  "https://tiles.overturemaps.org/2026-11-18.0/buildings.pmtiles";

export const OVERTURE_BUILDINGS_SOURCE_ID = "overture-buildings";
export const OSM_BUILDINGS_SOURCE_ID = "osm-buildings";
export const CONTEXT_BUILDINGS_LAYER_ID = "context-buildings-3d";
/** Id of the three.js IFC layer (layers/three-d-layer.ts). Not imported from
 *  there so three.js stays out of the main bundle. */
export const IFC_3D_LAYER_ID = "ifc-3d-model";

export type BuildingsSource = "overture" | "openfreemap";

/** 3D opens with buildings on until the user turns them off (user,
 *  2026-12-03). v2: the v1 key already holds the old default `false`. */
export const BUILDINGS_STORAGE_KEY = "ifcgref:osm-buildings:v2";
export const BUILDINGS_DEFAULT_ON = true;

/** Block colour per theme: light grey by day, dark slate in dark mode. */
export const BUILDINGS_LIGHT = { color: "#a3a3a3", opacity: 0.8 } as const;
export const BUILDINGS_DARK = { color: "#404040", opacity: 0.9 } as const;

function themePaint(theme: ResolvedTheme) {
  return theme === "dark" ? BUILDINGS_DARK : BUILDINGS_LIGHT;
}

const link = (href: string, text: string) =>
  `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

// Overture's required attribution (docs.overturemaps.org/attribution).
export const OVERTURE_BUILDINGS_SOURCE: VectorSourceSpecification = {
  type: "vector",
  url: `pmtiles://${OVERTURE_BUILDINGS_URL}`,
  bounds: [...SG_MAP_BOUNDS],
  attribution: `&copy; ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors")}, &copy; ${link("https://overturemaps.org", "Overture Maps Foundation")}, Google Open Buildings (CC BY 4.0), Microsoft (ODbL), Esri Community Maps contributors (CC BY 4.0)`,
};

// OpenFreeMap's required attribution.
export const OSM_BUILDINGS_SOURCE: VectorSourceSpecification = {
  type: "vector",
  url: "https://tiles.openfreemap.org/planet",
  // Explicit options win over the TileJSON's: no tiles outside Singapore.
  bounds: [...SG_MAP_BOUNDS],
  attribution: `${link("https://openfreemap.org", "OpenFreeMap")} ${link("https://www.openmaptiles.org/", "&copy; OpenMapTiles")} Data from ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap")}`,
};

const SOURCE_IDS: Record<BuildingsSource, string> = {
  overture: OVERTURE_BUILDINGS_SOURCE_ID,
  openfreemap: OSM_BUILDINGS_SOURCE_ID,
};
const SOURCES: Record<BuildingsSource, VectorSourceSpecification> = {
  overture: OVERTURE_BUILDINGS_SOURCE,
  openfreemap: OSM_BUILDINGS_SOURCE,
};

/** Metres per storey and the height of a building with neither height nor storeys. */
const STOREY_HEIGHT_M = 4;
const DEFAULT_HEIGHT_M = 8;

/**
 * Overture height: `height`, else `num_floors` × 4 m, else 8 m. Uses
 * `case`/`has`, not `coalesce`: "*" on a missing value is an error, and an
 * error zeroes the whole height (the spike's bug).
 */
const OVERTURE_HEIGHT: DataDrivenPropertyValueSpecification<number> = [
  "case",
  ["has", "height"],
  ["to-number", ["get", "height"]],
  ["has", "num_floors"],
  ["*", ["to-number", ["get", "num_floors"]], STOREY_HEIGHT_M],
  DEFAULT_HEIGHT_M,
];

const PAINT: Record<
  BuildingsSource,
  {
    height: DataDrivenPropertyValueSpecification<number>;
    base: DataDrivenPropertyValueSpecification<number>;
  }
> = {
  overture: {
    height: OVERTURE_HEIGHT,
    base: [
      "case",
      ["has", "min_height"],
      ["to-number", ["get", "min_height"]],
      0,
    ],
  },
  openfreemap: {
    height: ["coalesce", ["get", "render_height"], 0],
    base: ["coalesce", ["get", "render_min_height"], 0],
  },
};

/**
 * Drop OpenFreeMap buildings marked `hide_3d`, and (with a site outline) drop
 * those that touch the outline. MapLibre's `within` only tests points and
 * lines (always false for polygons, style-spec 24.8), so the filter uses
 * `distance`, which does handle polygon features: 0 when the building is
 * inside, overlaps or touches the outline.
 */
function buildingsFilter(
  source: BuildingsSource,
  footprint: ReadonlyArray<[number, number]> | null,
): FilterSpecification {
  const parts: Array<ExpressionSpecification> = [];
  if (source === "openfreemap") {
    parts.push(["!=", ["get", "hide_3d"], true]);
  }
  const first = footprint?.[0];
  if (footprint && footprint.length >= 3 && first) {
    const ring = [...footprint, first];
    parts.push([
      "!=",
      ["distance", { type: "Polygon", coordinates: [ring] }],
      0,
    ]);
  }
  return ["all", ...parts];
}

export function contextBuildingsLayer(
  source: BuildingsSource,
  footprint: ReadonlyArray<[number, number]> | null,
  theme: ResolvedTheme = "light",
): FillExtrusionLayerSpecification {
  const { color, opacity } = themePaint(theme);
  return {
    id: CONTEXT_BUILDINGS_LAYER_ID,
    type: "fill-extrusion",
    source: SOURCE_IDS[source],
    "source-layer": "building",
    // Building tiles are drawn from z13; below that it is too dense to help.
    minzoom: 13,
    filter: buildingsFilter(source, footprint),
    paint: {
      "fill-extrusion-color": color,
      "fill-extrusion-opacity": opacity,
      "fill-extrusion-height": PAINT[source].height,
      "fill-extrusion-base": PAINT[source].base,
    },
  };
}

/**
 * Which source to use after a map "error" event. An error from the Overture
 * source (its PMTiles header or a tile failing to load; MapLibre adds the
 * `sourceId`) switches to OpenFreeMap for the rest of the session. Aborted
 * requests (tiles no longer needed) are not failures.
 */
export function buildingsSourceAfterError(
  current: BuildingsSource,
  event: { sourceId?: unknown; error?: unknown },
): BuildingsSource {
  const aborted =
    event.error instanceof Error && event.error.name === "AbortError";
  return event.sourceId === OVERTURE_BUILDINGS_SOURCE_ID && !aborted
    ? "openfreemap"
    : current;
}

/** The slice of the MapLibre map the sync needs (lets tests pass a fake). */
export type ContextBuildingsMap = Pick<
  MlMap,
  | "getSource"
  | "addSource"
  | "removeSource"
  | "getLayer"
  | "addLayer"
  | "removeLayer"
  | "setFilter"
>;

/**
 * Add, update or remove the buildings source + layer, and swap the source
 * when it changes. Inserted below the IFC 3D layer so the model draws over
 * (and depth-tests against) the blocks; if the IFC layer is not there yet it
 * is added later, on top.
 */
export function syncContextBuildings(
  map: ContextBuildingsMap,
  {
    view,
    enabled,
    footprint,
    source,
    theme = "light",
  }: {
    view: "2d" | "3d";
    enabled: boolean;
    footprint: ReadonlyArray<[number, number]> | null;
    source: BuildingsSource;
    theme?: ResolvedTheme;
  },
): void {
  const wanted = view === "3d" && enabled ? SOURCE_IDS[source] : null;
  for (const id of Object.values(SOURCE_IDS)) {
    if (id !== wanted && map.getSource(id)) {
      if (map.getLayer(CONTEXT_BUILDINGS_LAYER_ID)) {
        map.removeLayer(CONTEXT_BUILDINGS_LAYER_ID);
      }
      map.removeSource(id);
    }
  }
  if (!wanted) {
    return;
  }
  if (!map.getSource(wanted)) {
    map.addSource(wanted, SOURCES[source]);
  }
  if (map.getLayer(CONTEXT_BUILDINGS_LAYER_ID)) {
    map.setFilter(
      CONTEXT_BUILDINGS_LAYER_ID,
      buildingsFilter(source, footprint),
    );
    return;
  }
  map.addLayer(
    contextBuildingsLayer(source, footprint, theme),
    map.getLayer(IFC_3D_LAYER_ID) ? IFC_3D_LAYER_ID : undefined,
  );
}

/** Repaint an existing buildings layer for the theme (no source/layer
 *  re-add, so no tile reload). Does nothing while the layer is off. */
export function setContextBuildingsTheme(
  map: Pick<MlMap, "getLayer" | "setPaintProperty">,
  theme: ResolvedTheme,
): void {
  if (!map.getLayer(CONTEXT_BUILDINGS_LAYER_ID)) {
    return;
  }
  const { color, opacity } = themePaint(theme);
  map.setPaintProperty(CONTEXT_BUILDINGS_LAYER_ID, "fill-extrusion-color", color);
  map.setPaintProperty(
    CONTEXT_BUILDINGS_LAYER_ID,
    "fill-extrusion-opacity",
    opacity,
  );
}
