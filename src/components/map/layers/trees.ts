/**
 * "Trees": 3D trees around the model, from the Meta & WRI canopy height map
 * (pre-cut by scripts/build-sg-trees.py into public/data/sg-trees.*).
 *
 * Each tree is drawn as in the approved design spike: a brown
 * trunk to 45 % of its height plus a crown of 4 stacked discs (8-sided:
 * ~4× less geometry than the spike's 12, and still reads as round).
 *
 * To stay smooth, geometry is only built for the trees within RADIUS_M of the
 * map centre (at most MAX_TREES), and rebuilt (setData) only after the centre
 * moves more than REBUILD_MOVE_M or the site outline changes. The file is
 * fetched once, lazily, the first time the switch is on in 3D.
 *
 * File format (sg-trees.bin): little-endian Uint16[count] x = metres east of
 * lon0, then Uint16[count] y = metres north of lat0, then Uint8[count] height
 * in metres; sorted by y then x. Read as typed-array views (platform byte
 * order, which is little-endian on every browser platform).
 */

import type {
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  GeoJSONSource,
  GeoJSONSourceSpecification,
  Map as MlMap,
} from "maplibre-gl";
import type { ResolvedTheme } from "../../../lib/theme";
import { IFC_3D_LAYER_ID } from "./context-buildings";

/** 3D opens with trees on until the user turns them off; remembered (user,
 *  2026-12-03). v2: the v1 key already holds the old default `false`. */
export const TREES_STORAGE_KEY = "ifcgref:trees:v2";
export const TREES_DEFAULT_ON = true;

export const RADIUS_M = 700;
export const MAX_TREES = 6000;
/** Rebuild only after the centre has moved this far from the last build. */
export const REBUILD_MOVE_M = 250;
/** No fetch / build further out than this (the layers show from z15). */
const MIN_BUILD_ZOOM = 14.5;
const LAYER_MIN_ZOOM = 15;

export const TREE_TRUNKS_SOURCE_ID = "trees-trunks";
export const TREE_CROWNS_SOURCE_ID = "trees-crowns";
export const TREE_TRUNKS_LAYER_ID = "trees-trunks-3d";
export const TREE_CROWNS_LAYER_ID = "trees-crowns-3d";

const TREES_ATTRIBUTION =
  'Canopy height © <a href="https://registry.opendata.aws/dataforgood-fb-forestsv2/" target="_blank" rel="noopener noreferrer">Meta &amp; WRI</a>, CC BY 4.0 · imagery © 2016 Vantor';

export interface TreesMeta {
  version: number;
  count: number;
  lon0: number;
  lat0: number;
  metresPerDegLon: number;
  metresPerDegLat: number;
}

export interface TreeData extends TreesMeta {
  x: Uint16Array;
  y: Uint16Array;
  h: Uint8Array;
}

export function decodeTrees(meta: TreesMeta, buffer: ArrayBuffer): TreeData {
  const n = meta.count;
  if (meta.version !== 1 || buffer.byteLength !== n * 5) {
    throw new Error(
      `sg-trees: expected version 1 and ${String(n * 5)} bytes, got version ${String(meta.version)} and ${String(buffer.byteLength)} bytes`,
    );
  }
  return {
    ...meta,
    x: new Uint16Array(buffer, 0, n),
    y: new Uint16Array(buffer, n * 2, n),
    h: new Uint8Array(buffer, n * 4, n),
  };
}

export function treeLonLat(data: TreeData, index: number): [number, number] {
  return [
    data.lon0 + (data.x[index] ?? 0) / data.metresPerDegLon,
    data.lat0 + (data.y[index] ?? 0) / data.metresPerDegLat,
  ];
}

let cached: Promise<TreeData> | null = null;

/** Fetch + decode the island's tree file once per session. */
export function loadSgTrees(): Promise<TreeData> {
  cached ??= (async () => {
    const base = `${import.meta.env.BASE_URL}data/sg-trees`;
    const [metaResponse, binResponse] = await Promise.all([
      fetch(`${base}.json`),
      fetch(`${base}.bin`),
    ]);
    if (!metaResponse.ok || !binResponse.ok) {
      throw new Error("sg-trees: file not found");
    }
    const meta = (await metaResponse.json()) as TreesMeta;
    return decodeTrees(meta, await binResponse.arrayBuffer());
  })().catch((error: unknown) => {
    cached = null; // let a later switch-on try again
    throw error;
  });
  return cached;
}

const crownRadius = (h: number) => Math.min(6, Math.max(1.8, h * 0.28));
const trunkRadius = (h: number) => Math.max(0.25, h * 0.025);

/** Index of the first tree with y >= value (data is sorted by y). */
function lowerBound(y: Uint16Array, value: number): number {
  let lo = 0;
  let hi = y.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((y[mid] ?? 0) < value) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** Squared distance from (px, py) to segment a–b. */
function segmentDistanceSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  const ex = ax + t * dx - px;
  const ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/** True when the crown (radius r at px, py) is inside or touches the ring. */
function crownTouchesRing(
  ring: ReadonlyArray<[number, number]>,
  px: number,
  py: number,
  r: number,
): boolean {
  let inside = false;
  let previous = ring.at(-1);
  for (const point of ring) {
    if (!previous) {
      break;
    }
    const [ax, ay] = point;
    const [bx, by] = previous;
    previous = point;
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
      inside = !inside;
    }
    if (segmentDistanceSq(px, py, ax, ay, bx, by) <= r * r) {
      return true;
    }
  }
  return inside;
}

/**
 * Indices of the trees to draw: within RADIUS_M of `centre`, not inside or
 * touching the site outline, at most MAX_TREES (the tallest).
 */
export function selectTrees(
  data: TreeData,
  centre: readonly [number, number],
  footprint: ReadonlyArray<readonly [number, number]> | null,
): Array<number> {
  const cx = (centre[0] - data.lon0) * data.metresPerDegLon;
  const cy = (centre[1] - data.lat0) * data.metresPerDegLat;
  const ring =
    footprint && footprint.length >= 3
      ? footprint.map(([lon, lat]): [number, number] => [
          (lon - data.lon0) * data.metresPerDegLon,
          (lat - data.lat0) * data.metresPerDegLat,
        ])
      : null;
  // Bounding box of the outline, grown by the largest crown (6 m).
  const box = ring && {
    minX: Math.min(...ring.map((p) => p[0])) - 6,
    maxX: Math.max(...ring.map((p) => p[0])) + 6,
    minY: Math.min(...ring.map((p) => p[1])) - 6,
    maxY: Math.max(...ring.map((p) => p[1])) + 6,
  };

  const radiusSq = RADIUS_M * RADIUS_M;
  const picked: Array<number> = [];
  const end = lowerBound(data.y, cy + RADIUS_M + 1);
  for (let index = lowerBound(data.y, cy - RADIUS_M); index < end; index++) {
    const dx = (data.x[index] ?? 0) - cx;
    const dy = (data.y[index] ?? 0) - cy;
    if (dx * dx + dy * dy > radiusSq) {
      continue;
    }
    if (ring && box) {
      const px = data.x[index] ?? 0;
      const py = data.y[index] ?? 0;
      if (
        px >= box.minX &&
        px <= box.maxX &&
        py >= box.minY &&
        py <= box.maxY &&
        crownTouchesRing(ring, px, py, crownRadius(data.h[index] ?? 0))
      ) {
        continue;
      }
    }
    picked.push(index);
  }
  if (picked.length <= MAX_TREES) {
    return picked;
  }

  // Keep the tallest: find the cut-off height with a histogram (heights are
  // whole metres 0–255), keep all above it, then fill up at the cut-off.
  const histogram = new Uint32Array(256);
  for (const index of picked) {
    const h = data.h[index] ?? 0;
    histogram[h] = (histogram[h] ?? 0) + 1;
  }
  let cutoff = 255;
  let above = 0;
  while (cutoff > 0 && above + (histogram[cutoff] ?? 0) < MAX_TREES) {
    above += histogram[cutoff] ?? 0;
    cutoff--;
  }
  let room = MAX_TREES - above;
  return picked.filter((index) => {
    const h = data.h[index] ?? 0;
    if (h > cutoff) {
      return true;
    }
    if (h === cutoff && room > 0) {
      room--;
      return true;
    }
    return false;
  });
}

// [radius × crown radius, base × height, top × height, shade] — spike's TIERS.
const TIERS = [
  [0.7, 0.35, 0.5, 0],
  [1, 0.45, 0.75, 1],
  [0.85, 0.72, 0.9, 2],
  [0.5, 0.88, 1, 3],
] as const;

export const SIDES = 8;
// Unit circle, computed once.
const COS = Array.from({ length: SIDES }, (_, k) =>
  Math.cos((k / SIDES) * 2 * Math.PI),
);
const SIN = Array.from({ length: SIDES }, (_, k) =>
  Math.sin((k / SIDES) * 2 * Math.PI),
);

type TreeCollection = GeoJSON.FeatureCollection<
  GeoJSON.Polygon,
  Record<string, number>
>;

/** Trunk discs and crown discs (4 per tree) for the given tree indices. */
export function buildTreeFeatures(
  data: TreeData,
  indices: ReadonlyArray<number>,
): { trunks: TreeCollection; crowns: TreeCollection } {
  const kx = 1 / data.metresPerDegLon;
  const ky = 1 / data.metresPerDegLat;
  // Unit circle in degrees (plain loops: this runs up to 30,000 times per build).
  const ux = COS.map((c) => c * kx);
  const uy = SIN.map((v) => v * ky);
  const disc = (lon: number, lat: number, r: number): GeoJSON.Polygon => {
    const first: [number, number] = [
      lon + r * (ux[0] ?? 0),
      lat + r * (uy[0] ?? 0),
    ];
    const ring = [first];
    for (let k = 1; k < SIDES; k++) {
      ring.push([lon + r * (ux[k] ?? 0), lat + r * (uy[k] ?? 0)]);
    }
    ring.push(first);
    return { type: "Polygon", coordinates: [ring] };
  };
  const trunks: TreeCollection["features"] = [];
  const crowns: TreeCollection["features"] = [];
  for (const index of indices) {
    const h = data.h[index] ?? 0;
    const [lon, lat] = treeLonLat(data, index);
    const cr = crownRadius(h);
    const variety = ((data.x[index] ?? 0) + (data.y[index] ?? 0)) % 3; // colour variety
    trunks.push({
      type: "Feature",
      properties: { h: h * 0.45 },
      geometry: disc(lon, lat, trunkRadius(h)),
    });
    for (const [k, base, top, shade] of TIERS) {
      crowns.push({
        type: "Feature",
        properties: { b: h * base, t: h * top, s: shade + variety },
        geometry: disc(lon, lat, cr * k),
      });
    }
  }
  return {
    trunks: { type: "FeatureCollection", features: trunks },
    crowns: { type: "FeatureCollection", features: crowns },
  };
}

/** Tree colours per theme: the spike's greens by day, deeper and duller at
 *  night so trees sit with the dark grey buildings (#404040). Crown = 4
 *  stops, darker low in the crown, lighter on top (fake sunlight). */
export const TREE_COLOURS = {
  light: {
    trunk: "#6b4a2b",
    crown: ["#1f5a2a", "#2f7a3a", "#4f9e4a", "#6bb45a"],
  },
  dark: {
    trunk: "#3d2c1c",
    crown: ["#123a1a", "#1a4a22", "#27602d", "#356f38"],
  },
} as const;

function crownColour(theme: ResolvedTheme): ExpressionSpecification {
  const [c0, c1, c2, c3] = TREE_COLOURS[theme].crown;
  return ["interpolate", ["linear"], ["get", "s"], 0, c0, 2, c1, 4, c2, 5, c3];
}

function trunksLayer(theme: ResolvedTheme): FillExtrusionLayerSpecification {
  return {
    id: TREE_TRUNKS_LAYER_ID,
    type: "fill-extrusion",
    source: TREE_TRUNKS_SOURCE_ID,
    minzoom: LAYER_MIN_ZOOM,
    paint: {
      "fill-extrusion-color": TREE_COLOURS[theme].trunk,
      "fill-extrusion-height": ["get", "h"],
      "fill-extrusion-base": 0,
    },
  };
}

function crownsLayer(theme: ResolvedTheme): FillExtrusionLayerSpecification {
  return {
    id: TREE_CROWNS_LAYER_ID,
    type: "fill-extrusion",
    source: TREE_CROWNS_SOURCE_ID,
    minzoom: LAYER_MIN_ZOOM,
    paint: {
      "fill-extrusion-base": ["get", "b"],
      "fill-extrusion-height": ["get", "t"],
      "fill-extrusion-color": crownColour(theme),
    },
  };
}

/** The slice of the MapLibre map the sync needs (lets tests pass a fake). */
export type TreesMap = Pick<
  MlMap,
  | "getSource"
  | "addSource"
  | "removeSource"
  | "getLayer"
  | "addLayer"
  | "removeLayer"
  | "getCenter"
  | "getZoom"
  | "setPaintProperty"
  | "on"
  | "off"
>;

interface TreesState {
  view: "2d" | "3d";
  enabled: boolean;
  footprint: ReadonlyArray<[number, number]> | null;
  /** Default "light". */
  theme?: ResolvedTheme;
}

/**
 * Keeps the trees sources + layers in step with view, switch, outline and the
 * map centre. `update` is called on every state change; `dispose` detaches
 * listeners (on unmount).
 */
export function createTreeLayerSync(
  map: TreesMap,
  load: () => Promise<TreeData> = loadSgTrees,
): { update: (state: TreesState) => void; dispose: () => void } {
  let state: TreesState = { view: "2d", enabled: false, footprint: null };
  let data: TreeData | null = null;
  let loading = false;
  let built: {
    lon: number;
    lat: number;
    footprint: TreesState["footprint"];
  } | null = null;

  /** Theme the existing layers are painted in (null: no layers). */
  let painted: ResolvedTheme | null = null;

  const active = () => state.view === "3d" && state.enabled;

  function repaint() {
    const theme = state.theme ?? "light";
    if (painted === null || painted === theme) {
      return;
    }
    map.setPaintProperty(
      TREE_TRUNKS_LAYER_ID,
      "fill-extrusion-color",
      TREE_COLOURS[theme].trunk,
    );
    map.setPaintProperty(
      TREE_CROWNS_LAYER_ID,
      "fill-extrusion-color",
      crownColour(theme),
    );
    painted = theme;
  }

  function remove() {
    for (const id of [TREE_CROWNS_LAYER_ID, TREE_TRUNKS_LAYER_ID]) {
      if (map.getLayer(id)) {
        map.removeLayer(id);
      }
    }
    for (const id of [TREE_CROWNS_SOURCE_ID, TREE_TRUNKS_SOURCE_ID]) {
      if (map.getSource(id)) {
        map.removeSource(id);
      }
    }
    built = null;
    painted = null;
  }

  function refresh() {
    if (!active() || map.getZoom() < MIN_BUILD_ZOOM) {
      return;
    }
    if (!data) {
      if (!loading) {
        loading = true;
        load()
          .then((loaded) => {
            data = loaded;
            refresh();
          })
          .catch((error: unknown) => {
            console.error(error);
          })
          .finally(() => {
            loading = false;
          });
      }
      return;
    }
    const { lng, lat } = map.getCenter();
    if (built?.footprint === state.footprint) {
      const moved = Math.hypot(
        (lng - built.lon) * data.metresPerDegLon,
        (lat - built.lat) * data.metresPerDegLat,
      );
      if (moved <= REBUILD_MOVE_M) {
        return;
      }
    }
    const { trunks, crowns } = buildTreeFeatures(
      data,
      selectTrees(data, [lng, lat], state.footprint),
    );
    built = { lon: lng, lat, footprint: state.footprint };
    const trunkSource = map.getSource<GeoJSONSource>(TREE_TRUNKS_SOURCE_ID);
    const crownSource = map.getSource<GeoJSONSource>(TREE_CROWNS_SOURCE_ID);
    if (trunkSource && crownSource) {
      trunkSource.setData(trunks);
      crownSource.setData(crowns);
      return;
    }
    const trunkSpec: GeoJSONSourceSpecification = {
      type: "geojson",
      data: trunks,
      attribution: TREES_ATTRIBUTION,
    };
    map.addSource(TREE_TRUNKS_SOURCE_ID, trunkSpec);
    map.addSource(TREE_CROWNS_SOURCE_ID, { type: "geojson", data: crowns });
    // Below the IFC 3D layer so the model draws over the trees; if the IFC
    // layer is not there yet it is added later, on top.
    const before = map.getLayer(IFC_3D_LAYER_ID) ? IFC_3D_LAYER_ID : undefined;
    const theme = state.theme ?? "light";
    map.addLayer(trunksLayer(theme), before);
    map.addLayer(crownsLayer(theme), before);
    painted = theme;
  }

  const onMoveEnd = () => {
    refresh();
  };

  return {
    update(next) {
      const wasActive = active();
      state = next;
      if (!active()) {
        if (wasActive) {
          map.off("moveend", onMoveEnd);
        }
        remove();
        return;
      }
      if (!wasActive) {
        map.on("moveend", onMoveEnd);
      }
      repaint();
      refresh();
    },
    dispose() {
      map.off("moveend", onMoveEnd);
      state = { ...state, enabled: false };
    },
  };
}
