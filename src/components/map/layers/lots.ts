/**
 * "Lots": SLA land lot outlines with their lot numbers (LOT_KEY), from the
 * committed 1 km cells in public/data/lots/.
 *
 * - Only from zoom 16: below it nothing is fetched and the layers are hidden.
 * - Fetches the lot cells under the view, at most the 3 × 3 around the centre
 *   (9), on every move end. Loaded cells are reused; a response for an older
 *   view is ignored. A listed cell that fails hides the layer (retried on the
 *   next move).
 * - Lines drape on the 3D terrain on their own (MapLibre line layer), so the
 *   same layers serve 2D and 3D.
 * - Labels need glyphs: the style's `glyphs` (OpenFreeMap fonts). If they
 *   fail, MapLibre logs an error and draws the lines without labels.
 * - The open-data notice is the source's attribution: MapLibre credits a
 *   source only while one of its layers shows (zoom ≥ 16, switch on).
 */

import type {
  FilterSpecification,
  GeoJSONSource,
  LineLayerSpecification,
  Map as MlMap,
  SymbolLayerSpecification,
} from "maplibre-gl";
import proj4 from "proj4";
import { lookupCrs } from "#modules/crs";
import { loadLotCell, loadLotsIndex, type LotsIndex } from "../../../lib/lots-data";
import type { LotFeature, Polygon, Ring } from "../../../lib/lots-types";
import type { ResolvedTheme } from "../../../lib/theme";
import { FOOTPRINT_FILL_LAYER_ID, LOT_COLOURS } from "../style";
import { IFC_3D_LAYER_ID } from "./context-buildings";

/** On until the user turns it off; remembered. */
export const LOTS_STORAGE_KEY = "ifcgref:lots:v1";
export const LOTS_DEFAULT_ON = true;

export const LOTS_MIN_ZOOM = 16;
/** The 3 × 3 cells around the view centre. */
export const LOTS_MAX_CELLS = 9;
/** Loaded cells kept for reuse (beyond the ones in view). */
const CACHE_CELLS = 36;

export const LOTS_SOURCE_ID = "sla-lots";
export const LOTS_LINE_LAYER_ID = "sla-lots-line";
export const LOTS_LABEL_LAYER_ID = "sla-lots-label";
/** A font stack OpenFreeMap serves (MAP_GLYPHS_URL). */
export const LOTS_FONT = ["Noto Sans Regular"];
const LABEL_SIZE = 11;

const LICENCE_URL = "https://data.gov.sg/open-data-licence";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Singapore",
  });

/** The map credits notice, licence name linked. */
export function lotsNotice(accessed: string): string {
  return `Contains information from SLA Cadastral Land Parcel and URA Master Plan 2025 Land Use (amendments) accessed on ${formatDate(accessed)} from data.gov.sg, made available under the <a href="${LICENCE_URL}" target="_blank" rel="noopener noreferrer">Singapore Open Data Licence v1.0</a>`;
}

// ---------------------------------------------------------------- labels

/** Sorted coordinates where the line `[axis] = value` crosses the polygon's
 *  edges (the other coordinate). */
function crossings(polygon: Polygon, value: number, axis: 0 | 1): Array<number> {
  const other = axis === 0 ? 1 : 0;
  const hits: Array<number> = [];
  for (const ring of polygon) {
    let previous = ring.at(-1);
    for (const point of ring) {
      if (previous) {
        const a = point[axis];
        const b = previous[axis];
        if (a > value !== b > value) {
          hits.push(point[other] + ((value - a) * (previous[other] - point[other])) / (b - a));
        }
      }
      previous = point;
    }
  }
  return hits.toSorted((x, y) => x - y);
}

/** Length of the inside run through `point` along the given axis (0 = E–W). */
function runThrough(polygon: Polygon, point: [number, number], axis: 0 | 1): number {
  const along = axis === 0 ? 0 : 1;
  const hits = crossings(polygon, point[axis === 0 ? 1 : 0], axis === 0 ? 1 : 0);
  for (let index = 0; index + 1 < hits.length; index += 2) {
    const from = hits[index] ?? 0;
    const to = hits[index + 1] ?? 0;
    if (point[along] >= from && point[along] <= to) {
      return to - from;
    }
  }
  return 0;
}

function ringArea(ring: Ring): number {
  let twice = 0;
  let previous = ring.at(-1);
  for (const point of ring) {
    if (previous) {
      twice += previous[0] * point[1] - point[0] * previous[1];
    }
    previous = point;
  }
  return Math.abs(twice) / 2;
}

/** Area-weighted centre of a ring (null when degenerate). */
function centroid(ring: Ring): [number, number] | null {
  let twice = 0;
  let cx = 0;
  let cy = 0;
  const [ox = 0, oy = 0] = ring[0] ?? [];
  let previous = ring.at(-1);
  for (const point of ring) {
    if (previous) {
      // Relative to the first corner: SVY21 values are large.
      const ax = previous[0] - ox;
      const ay = previous[1] - oy;
      const bx = point[0] - ox;
      const by = point[1] - oy;
      const cross = ax * by - bx * ay;
      twice += cross;
      cx += (ax + bx) * cross;
      cy += (ay + by) * cross;
    }
    previous = point;
  }
  return twice === 0 ? null : [ox + cx / (3 * twice), oy + cy / (3 * twice)];
}

/**
 * A point inside the lot for its label: the centre when that is inside,
 * else the middle of the widest inside run of the E–W line through the
 * centre (or through the bbox middle). Null for a degenerate lot.
 */
export function lotLabelPoint(polygon: Polygon): [number, number] | null {
  const outer = polygon[0];
  if (!outer || outer.length < 3) {
    return null;
  }
  const centre = centroid(outer);
  if (centre && runThrough(polygon, centre, 0) > 0) {
    return centre;
  }
  const norths = outer.map((p) => p[1]);
  const middle = (Math.min(...norths) + Math.max(...norths)) / 2;
  for (const north of centre ? [centre[1], middle] : [middle]) {
    const hits = crossings(polygon, north, 1);
    let best: [number, number] | null = null;
    for (let index = 0; index + 1 < hits.length; index += 2) {
      const from = hits[index] ?? 0;
      const to = hits[index + 1] ?? 0;
      if (!best || to - from > best[1] - best[0]) {
        best = [from, to];
      }
    }
    if (best && best[1] > best[0]) {
      return [(best[0] + best[1]) / 2, north];
    }
  }
  return null;
}

/** Metres per pixel at zoom 0 on the equator (512 px world). */
const METRES_PER_PIXEL_Z0 = 78_271.517;

/** Lowest zoom at which the label fits inside the lot (its E–W and N–S
 *  runs through the label point), so small lots drop their number. */
function labelMinZoom(polygon: Polygon, point: [number, number], key: string, lat: number): number {
  const metres = METRES_PER_PIXEL_Z0 * Math.cos((lat * Math.PI) / 180);
  const widthPx = key.length * LABEL_SIZE * 0.6 + 4;
  const heightPx = LABEL_SIZE + 3;
  const width = runThrough(polygon, point, 0);
  const height = runThrough(polygon, point, 1);
  if (width <= 0 || height <= 0) {
    return 99;
  }
  return Math.max(Math.log2((metres * widthPx) / width), Math.log2((metres * heightPx) / height));
}

// ---------------------------------------------------------------- features

export interface Svy21Projection {
  toLonLat: (east: number, north: number) => [number, number];
  toSvy: (lon: number, lat: number) => [number, number];
}

/** EPSG:3414 ↔ WGS84 through the app's CRS manifest (registers the proj4 def). */
async function svy21Projection(): Promise<Svy21Projection> {
  const def = await lookupCrs(3414);
  if (def.isErr()) {
    throw new Error(`Lots: EPSG:3414 not available (${def.error.kind})`);
  }
  const convert = proj4("EPSG:3414", "EPSG:4326");
  return {
    toLonLat: (east, north) => convert.forward<[number, number]>([east, north]),
    toSvy: (lon, lat) => convert.inverse<[number, number]>([lon, lat]),
  };
}

type LotsFeature = GeoJSON.Feature<GeoJSON.Geometry, { k: string; minz?: number; a?: number }>;
interface CellLot {
  k: string;
  features: Array<LotsFeature>;
}

function lotFeatures(lot: LotFeature, projection: Svy21Projection): CellLot {
  const toLonLat = (ring: Ring) => {
    const coordinates = ring.map(([east, north]) => projection.toLonLat(east, north));
    const first = coordinates[0];
    return first ? [...coordinates, first] : coordinates;
  };
  const outline: LotsFeature = {
    type: "Feature",
    properties: { k: lot.k },
    geometry: {
      type: "MultiPolygon",
      coordinates: lot.polys.map((polygon) => polygon.map((ring) => toLonLat(ring))),
    },
  };
  const features = [outline];
  // Label on the biggest part.
  let biggest: Polygon | undefined;
  for (const polygon of lot.polys) {
    if (!biggest || ringArea(polygon[0] ?? []) > ringArea(biggest[0] ?? [])) {
      biggest = polygon;
    }
  }
  const point = biggest && lotLabelPoint(biggest);
  if (biggest && point) {
    const [lon, lat] = projection.toLonLat(point[0], point[1]);
    features.push({
      type: "Feature",
      properties: {
        k: lot.k,
        minz: labelMinZoom(biggest, point, lot.k, lat),
        a: ringArea(biggest[0] ?? []),
      },
      geometry: { type: "Point", coordinates: [lon, lat] },
    });
  }
  return { k: lot.k, features };
}

// ---------------------------------------------------------------- layers

const haloColour = (theme: ResolvedTheme) => {
  const { halo, haloOpacity } = LOT_COLOURS[theme];
  if (haloOpacity === 1) {
    return halo;
  }
  const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(halo.slice(index, index + 2), 16));
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String(haloOpacity)})`;
};

function lineLayer(theme: ResolvedTheme): LineLayerSpecification {
  return {
    id: LOTS_LINE_LAYER_ID,
    type: "line",
    source: LOTS_SOURCE_ID,
    minzoom: LOTS_MIN_ZOOM,
    filter: ["!=", ["geometry-type"], "Point"],
    paint: {
      "line-color": LOT_COLOURS[theme].line,
      "line-opacity": LOT_COLOURS[theme].lineOpacity,
      "line-width": 1,
    },
  };
}

const LABEL_FILTER: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "Point"],
  [">=", ["zoom"], ["get", "minz"]],
];

function labelLayer(theme: ResolvedTheme): SymbolLayerSpecification {
  return {
    id: LOTS_LABEL_LAYER_ID,
    type: "symbol",
    source: LOTS_SOURCE_ID,
    minzoom: LOTS_MIN_ZOOM,
    filter: LABEL_FILTER,
    layout: {
      "text-field": ["get", "k"],
      "text-font": LOTS_FONT,
      "text-size": LABEL_SIZE,
      // Horizontal on screen, also when the map is rotated or pitched.
      "text-rotation-alignment": "viewport",
      "text-pitch-alignment": "viewport",
      // Collision: bigger lots win the space.
      "symbol-sort-key": ["-", ["get", "a"]],
    },
    paint: {
      "text-color": LOT_COLOURS[theme].label,
      "text-halo-color": haloColour(theme),
      "text-halo-width": 1.5,
    },
  };
}

// ---------------------------------------------------------------- sync

/** The slice of the MapLibre map the sync needs (lets tests pass a fake). */
export type LotsMap = Pick<
  MlMap,
  | "getSource"
  | "addSource"
  | "removeSource"
  | "getLayer"
  | "addLayer"
  | "removeLayer"
  | "setPaintProperty"
  | "getZoom"
  | "getCenter"
  | "getBounds"
  | "on"
  | "off"
>;

interface LotsState {
  enabled: boolean;
  theme: ResolvedTheme;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Keeps the Lots source + layers in step with the switch, theme and map
 * moves. `update` on every state change; `dispose` on unmount.
 */
export function createLotsLayerSync(
  map: LotsMap,
  {
    fetcher = fetch,
    projection = svy21Projection,
  }: { fetcher?: Fetcher; projection?: () => Promise<Svy21Projection> } = {},
): { update: (state: LotsState) => void; dispose: () => void } {
  let state: LotsState = { enabled: false, theme: "light" };
  let index: Promise<LotsIndex | "unavailable"> | null = null;
  let svy: Promise<Svy21Projection> | null = null;
  const cells = new Map<string, Promise<Array<CellLot> | "unavailable">>();
  /** Bumped by every refresh / switch-off: older responses are dropped. */
  let generation = 0;
  let painted: ResolvedTheme | null = null;
  /** Cells on the map now: a small pan shows the same ones, nothing to do. */
  let shownKeys = "";

  function getCell(key: string, lotsIndex: LotsIndex, toLonLat: Svy21Projection) {
    let cell = cells.get(key);
    if (!cell) {
      cell = loadLotCell(key, lotsIndex, fetcher).then((lots) =>
        lots === "unavailable" ? lots : lots.map((lot) => lotFeatures(lot, toLonLat)),
      );
      cells.set(key, cell);
      void cell.then((result) => {
        if (result === "unavailable") {
          cells.delete(key); // try again on the next move
        }
      });
    }
    return cell;
  }

  /** Cell keys under the view, clipped to the 3 × 3 around the centre. */
  function viewCells(lotsIndex: LotsIndex, toSvy: Svy21Projection["toSvy"]): Array<string> {
    const size = lotsIndex.cellSizeM;
    const bounds = map.getBounds();
    const corners = [
      toSvy(bounds.getWest(), bounds.getSouth()),
      toSvy(bounds.getEast(), bounds.getSouth()),
      toSvy(bounds.getWest(), bounds.getNorth()),
      toSvy(bounds.getEast(), bounds.getNorth()),
    ];
    const { lng, lat } = map.getCenter();
    const [centreE, centreN] = toSvy(lng, lat);
    const cellE = Math.floor(centreE / size);
    const cellN = Math.floor(centreN / size);
    const range = (values: Array<number>, centre: number) => [
      Math.max(Math.floor(Math.min(...values) / size), centre - 1),
      Math.min(Math.floor(Math.max(...values) / size), centre + 1),
    ];
    const [fromE = 0, toE = -1] = range(corners.map((c) => c[0]), cellE);
    const [fromN = 0, toN = -1] = range(corners.map((c) => c[1]), cellN);
    const keys: Array<string> = [];
    for (let east = fromE; east <= toE; east++) {
      for (let north = fromN; north <= toN; north++) {
        keys.push(`${String(east)}_${String(north)}`);
      }
    }
    return keys;
  }

  function show(collection: GeoJSON.FeatureCollection | null, accessed: string) {
    const source = map.getSource<GeoJSONSource>(LOTS_SOURCE_ID);
    if (source) {
      source.setData(collection ?? { type: "FeatureCollection", features: [] });
      return;
    }
    if (!collection) {
      return; // failed before anything showed: no layer, no credits
    }
    map.addSource(LOTS_SOURCE_ID, {
      type: "geojson",
      data: collection,
      attribution: lotsNotice(accessed),
    });
    // Under the site outline (and the IFC model in 3D), above the basemap.
    const before = [FOOTPRINT_FILL_LAYER_ID, IFC_3D_LAYER_ID].find((id) => map.getLayer(id));
    map.addLayer(lineLayer(state.theme), before);
    map.addLayer(labelLayer(state.theme), before);
    painted = state.theme;
  }

  async function load(run: number) {
    index ??= loadLotsIndex(fetcher);
    svy ??= projection();
    const [lotsIndex, toLonLat] = await Promise.all([index, svy]);
    if (run !== generation) {
      return;
    }
    if (lotsIndex === "unavailable") {
      index = null;
      return;
    }
    const keys = viewCells(lotsIndex, toLonLat.toSvy);
    const loaded = await Promise.all(keys.map((key) => getCell(key, lotsIndex, toLonLat)));
    if (run !== generation || !state.enabled) {
      return;
    }
    // Forget the oldest cells out of view.
    for (const key of cells.keys()) {
      if (cells.size <= CACHE_CELLS) {
        break;
      }
      if (!keys.includes(key)) {
        cells.delete(key);
      }
    }
    if (loaded.includes("unavailable")) {
      shownKeys = "";
      show(null, lotsIndex.accessed);
      return;
    }
    if (shownKeys === keys.join(",")) {
      return;
    }
    shownKeys = keys.join(",");
    const seen = new Set<string>();
    const features: Array<LotsFeature> = [];
    for (const lot of loaded.flatMap((cell) => (cell === "unavailable" ? [] : cell))) {
      if (!seen.has(lot.k)) {
        seen.add(lot.k);
        features.push(...lot.features);
      }
    }
    show({ type: "FeatureCollection", features }, lotsIndex.accessed);
  }

  function refresh() {
    generation++;
    if (!state.enabled || map.getZoom() < LOTS_MIN_ZOOM) {
      return;
    }
    const run = generation;
    load(run).catch((error: unknown) => {
      svy = null;
      console.error(error);
    });
  }

  function repaint() {
    const theme = state.theme;
    if (painted === null || painted === theme) {
      return;
    }
    map.setPaintProperty(LOTS_LINE_LAYER_ID, "line-color", LOT_COLOURS[theme].line);
    map.setPaintProperty(LOTS_LINE_LAYER_ID, "line-opacity", LOT_COLOURS[theme].lineOpacity);
    map.setPaintProperty(LOTS_LABEL_LAYER_ID, "text-color", LOT_COLOURS[theme].label);
    map.setPaintProperty(LOTS_LABEL_LAYER_ID, "text-halo-color", haloColour(theme));
    painted = theme;
  }

  function remove() {
    for (const id of [LOTS_LABEL_LAYER_ID, LOTS_LINE_LAYER_ID]) {
      if (map.getLayer(id)) {
        map.removeLayer(id);
      }
    }
    if (map.getSource(LOTS_SOURCE_ID)) {
      map.removeSource(LOTS_SOURCE_ID);
    }
    painted = null;
    shownKeys = "";
  }

  const onMoveEnd = () => {
    refresh();
  };

  return {
    update(next) {
      const wasOn = state.enabled;
      state = next;
      if (!next.enabled) {
        if (wasOn) {
          map.off("moveend", onMoveEnd);
        }
        generation++;
        remove();
        return;
      }
      repaint();
      if (!wasOn) {
        map.on("moveend", onMoveEnd);
        refresh();
      }
    },
    dispose() {
      map.off("moveend", onMoveEnd);
      generation++;
      state = { ...state, enabled: false };
    },
  };
}
