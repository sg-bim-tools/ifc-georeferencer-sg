/**
 * Site & lot matching. Pure
 * functions: SVY21 metres in, LotMatch out. No worker, no DOM.
 *
 * - Shares: a lattice of sample points inside the site; each point counts for
 *   the lot / zone it falls in. A lot's own coverage uses a lattice over the lot.
 * - Site lot: the site covers ≥ 50 % of the lot's own area. Lots holding
 *   ≥ 1 % of the site but not site lots "touch" and never count for the gap.
 * - Gap: the larger of (a) the farthest SITEBOUNDARY point from any site-lot
 *   edge (holes included) and (b) the farthest site-lot edge point from the
 *   SITEBOUNDARY, skipping points within 0.05 m of another site lot's edge
 *   (the line two site lots share).
 */

import gprCodes from "../../scripts/gpr-codes.json";
import type {
  LotFeature,
  LotMatch,
  LotMatchStatus,
  Polygon,
  Ring,
  ZoneFeature,
} from "./lots-types";

/** Gap at or under this is "matches" (Decision 1). */
const MATCH_MAX_GAP_M = 0.1;
/** Gap at or under this is "close"; above it "differs" (Decision 1). */
const CLOSE_MAX_GAP_M = 1;
const SITE_LOT_MIN_COVERED_PCT = 50;
const LISTED_MIN_SITE_SHARE_PCT = 1;
const ON_LOTS_MIN_SITE_SHARE_PCT = 50;
const SHARED_EDGE_M = 0.05;
/** Sampling caps: lattice step ≥ 0.5 m, edge step ≥ 0.25 m, ~20,000 samples. */
const MAX_SAMPLES = 20_000;
const MIN_GRID_STEP_M = 0.5;
/** Each lot's own coverage lattice: step >= 0.25 m, ~2,000 samples. */
const LOT_SAMPLES = 2000;
const MIN_LOT_STEP_M = 0.25;
const MIN_EDGE_STEP_M = 0.25;
/** Segments per bounding-box chunk for nearest-edge searches. */
const CHUNK_SEGMENTS = 16;

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Located<T> {
  feature: T;
  box: Box;
}

/** Up to CHUNK_SEGMENTS consecutive edges of one ring, with their bbox. */
interface Chunk extends Box {
  owner: number;
  /** x0, y0, x1, y1, …: consecutive points; each pair is one edge. */
  points: Array<number>;
}

export function matchLot(
  site: Ring,
  lots: Array<LotFeature>,
  zones: Array<ZoneFeature>,
): LotMatch {
  const siteArea = Math.abs(signedArea(site));
  if (site.length < 3 || siteArea === 0) {
    return { status: "no-lot", maxGapM: null, lots: [], zones: [] };
  }
  const siteBox = boxOf(site);
  const lotsNear = near(lots, siteBox);
  const zonesNear = near(zones, siteBox);
  const lotHits = Array.from({ length: lotsNear.length }, () => 0);
  const zoneHits = Array.from({ length: zonesNear.length }, () => 0);

  const step = Math.max(MIN_GRID_STEP_M, Math.sqrt(siteArea / MAX_SAMPLES));
  let inside = 0;
  let lastLot = -1;
  let lastZone = -1;
  forEachInsidePoint([site], siteBox, step, (x, y) => {
    inside += 1;
    lastLot = indexContaining(lotsNear, x, y, lastLot);
    if (lastLot >= 0) {
      lotHits[lastLot] = (lotHits[lastLot] ?? 0) + 1;
    }
    lastZone = indexContaining(zonesNear, x, y, lastZone);
    if (lastZone >= 0) {
      zoneHits[lastZone] = (zoneHits[lastZone] ?? 0) + 1;
    }
  });
  if (inside === 0) {
    return { status: "no-lot", maxGapM: null, lots: [], zones: [] };
  }

  const sharePct = (hits: number) => (100 * hits) / inside;
  const listedLots: LotMatch["lots"] = [];
  const siteLots: Array<LotFeature> = [];
  let onLots = 0;
  for (const [index, { feature }] of lotsNear.entries()) {
    const hits = lotHits[index] ?? 0;
    if (hits === 0) {
      continue;
    }
    onLots += hits;
    const lotCoveredPct = coveredPct(feature, site);
    const siteSharePct = sharePct(hits);
    const isSite = lotCoveredPct >= SITE_LOT_MIN_COVERED_PCT;
    if (!isSite && siteSharePct < LISTED_MIN_SITE_SHARE_PCT) {
      continue;
    }
    if (isSite) {
      siteLots.push(feature);
    }
    listedLots.push({
      lotKey: feature.k,
      siteSharePct: round1(siteSharePct),
      lotCoveredPct: round1(lotCoveredPct),
      role: isSite ? "site" : "touches",
    });
  }
  listedLots.sort(
    (a, b) =>
      Number(b.role === "site") - Number(a.role === "site") ||
      b.siteSharePct - a.siteSharePct,
  );

  let status: LotMatchStatus;
  let maxGapM: number | null = null;
  if (sharePct(onLots) < ON_LOTS_MIN_SITE_SHARE_PCT) {
    status = "no-lot";
  } else if (siteLots.length === 0) {
    status = "differs";
  } else {
    maxGapM = Math.round(gapToLots(site, siteLots) * 1000) / 1000;
    status = statusOfGap(maxGapM);
  }

  return {
    status,
    maxGapM,
    lots: listedLots,
    zones: zoneShares(zonesNear, zoneHits, sharePct),
  };
}

function statusOfGap(gapM: number): LotMatchStatus {
  if (gapM <= MATCH_MAX_GAP_M) {
    return "matches";
  }
  return gapM <= CLOSE_MAX_GAP_M ? "close" : "differs";
}

/**
 * Share of the lot's own area inside the site, from a lattice over the lot
 * (not the site's, which is too coarse for lots far smaller than the site).
 */
function coveredPct(lot: LotFeature, site: Ring): number {
  const rings = lot.polys.flat();
  const box = boxOf(rings.flat());
  const step = Math.max(MIN_LOT_STEP_M, Math.sqrt(featureArea(lot) / LOT_SAMPLES));
  const columns = Math.max(1, Math.floor((box.maxX - box.minX) / step));
  const rows = Math.max(1, Math.floor((box.maxY - box.minY) / step));
  const x0 = box.minX + (box.maxX - box.minX - columns * step) / 2 + step / 2;
  const y0 = box.minY + (box.maxY - box.minY - rows * step) / 2 + step / 2;
  /** Lattice rows with low <= y < high. */
  const rowsIn = (low: number, high: number) => {
    const first = Math.max(0, Math.ceil((low - y0) / step));
    const last = Math.min(rows - 1, Math.ceil((high - y0) / step) - 1);
    return Math.max(0, last - first + 1);
  };
  const lotCrossings: Array<number> = [];
  const siteCrossings: Array<number> = [];
  let inLot = 0;
  let inSite = 0;
  // Per lattice column: count rows inside the lot, and inside lot ∩ site,
  // from the crossing intervals (no per-point tests).
  for (let column = 0; column < columns; column++) {
    const x = x0 + column * step;
    crossingsAt(rings, x, lotCrossings);
    crossingsAt([site], x, siteCrossings);
    for (let a = 0; a + 1 < lotCrossings.length; a += 2) {
      const low = lotCrossings[a] ?? 0;
      const high = lotCrossings[a + 1] ?? 0;
      inLot += rowsIn(low, high);
      for (let b = 0; b + 1 < siteCrossings.length; b += 2) {
        inSite += rowsIn(
          Math.max(low, siteCrossings[b] ?? 0),
          Math.min(high, siteCrossings[b + 1] ?? 0),
        );
      }
    }
  }
  return inLot > 0 ? (100 * inSite) / inLot : 0;
}

/** Zones with the same land use, GPR and text are one row. */
function zoneShares(
  zonesNear: Array<Located<ZoneFeature>>,
  zoneHits: Array<number>,
  sharePct: (hits: number) => number,
): LotMatch["zones"] {
  const rows = new Map<string, { zone: ZoneFeature; hits: number }>();
  for (const [index, { feature }] of zonesNear.entries()) {
    const hits = zoneHits[index] ?? 0;
    if (hits === 0) {
      continue;
    }
    const key = JSON.stringify([feature.lu, feature.gpr, feature.t]);
    const row = rows.get(key);
    if (row) {
      row.hits += hits;
    } else {
      rows.set(key, { zone: feature, hits });
    }
  }
  return [...rows.values()]
    .map(({ zone, hits }) => ({
      luDesc: zone.lu,
      gpr: zone.gpr,
      luText: zone.t,
      siteSharePct: round1(sharePct(hits)),
    }))
    .filter((row) => row.siteSharePct >= LISTED_MIN_SITE_SHARE_PCT)
    .toSorted((a, b) => b.siteSharePct - a.siteSharePct);
}

/** Decision 3: the larger of site → site-lot edges and site-lot edges → site. */
function gapToLots(site: Ring, siteLots: Array<LotFeature>): number {
  const lotRings: Array<{ ring: Ring; owner: number }> = [];
  for (const [owner, lot] of siteLots.entries()) {
    for (const polygon of lot.polys) {
      for (const ring of polygon) {
        lotRings.push({ ring, owner });
      }
    }
  }
  const lotEdges = new EdgeIndex(
    lotRings.flatMap(({ ring, owner }) => chunksOf(ring, owner)),
  );
  const siteEdges = new EdgeIndex(chunksOf(site, -1));

  let gap = 0;
  const siteStep = Math.max(MIN_EDGE_STEP_M, perimeter(site) / MAX_SAMPLES);
  forEachEdgePoint(site, siteStep, (x, y) => {
    gap = Math.max(gap, lotEdges.nearest(x, y));
  });

  const lotPerimeter = lotRings.reduce((sum, { ring }) => sum + perimeter(ring), 0);
  const lotStep = Math.max(MIN_EDGE_STEP_M, lotPerimeter / MAX_SAMPLES);
  for (const { ring, owner } of lotRings) {
    forEachEdgePoint(ring, lotStep, (x, y) => {
      if (
        siteLots.length > 1 &&
        lotEdges.nearest(x, y, owner, SHARED_EDGE_M) <= SHARED_EDGE_M
      ) {
        return;
      }
      gap = Math.max(gap, siteEdges.nearest(x, y));
    });
  }
  return gap;
}

export interface GprDescription {
  /** "max GPR 1.4", "GPR LND", or "—" when the zone has no GPR. */
  text: string;
  /** URA's meaning of a code, null when numeric or unsourced. */
  meaning: string | null;
  sourceUrl: string | null;
}

interface GprCode {
  meaning: string;
  sourceUrl: string;
  institutionNote?: string;
  institutionZones?: Array<string>;
}

const GPR_CODES = gprCodes as unknown as Record<string, GprCode | null | undefined>;
const NUMERIC_GPR = /^\d+(?:\.\d+)?$/;
const ROAD_ZONES = new Set(["ROAD", "WATERBODY"]);

/**
 * Master Plan GPR as card text. Numbers are maximums (MP2025 Written
 * Statement §5.1–5.2); codes take their meaning from scripts/gpr-codes.json
 * (each from a named URA source); unsourced codes show raw. Road and
 * Waterbody zones without a GPR show "—" with the Written Statement's rule.
 */
export function describeGpr(gpr: string | null, luDesc: string): GprDescription {
  const value = gpr?.trim() ?? "";
  const zone = luDesc.trim().toUpperCase();
  // MP2025 gives Road / Waterbody zones no GPR (MP2019 wrote "NA"); the
  // Written Statement §5.8–6.2 rule is about the zone, kept under "NA".
  const roadRule = GPR_CODES.NA;
  if (ROAD_ZONES.has(zone) && (value === "" || value === "NA") && roadRule) {
    return { text: "—", meaning: roadRule.meaning, sourceUrl: roadRule.sourceUrl };
  }
  if (value === "") {
    return { text: "—", meaning: null, sourceUrl: null };
  }
  if (NUMERIC_GPR.test(value)) {
    return { text: `max GPR ${value}`, meaning: null, sourceUrl: null };
  }
  const code = value.startsWith("_") ? undefined : GPR_CODES[value];
  if (!code) {
    return { text: `GPR ${value}`, meaning: null, sourceUrl: null };
  }
  const meaning =
    code.institutionNote && code.institutionZones?.includes(zone)
      ? `${code.meaning}. ${code.institutionNote}`
      : code.meaning;
  return { text: `GPR ${value}`, meaning, sourceUrl: code.sourceUrl };
}

// ---- geometry ----

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function signedArea(ring: Ring): number {
  let sum = 0;
  for (const [index, [x0, y0]] of ring.entries()) {
    const [x1, y1] = ring[(index + 1) % ring.length] ?? [x0, y0];
    sum += x0 * y1 - x1 * y0;
  }
  return sum / 2;
}

function polygonArea(polygon: Polygon): number {
  const [outer, ...holes] = polygon;
  const holeArea = holes.reduce((sum, hole) => sum + Math.abs(signedArea(hole)), 0);
  return outer ? Math.abs(signedArea(outer)) - holeArea : 0;
}

function featureArea(feature: { polys: Array<Polygon> }): number {
  return feature.polys.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
}

function perimeter(ring: Ring): number {
  let sum = 0;
  for (const [index, [x0, y0]] of ring.entries()) {
    const [x1, y1] = ring[(index + 1) % ring.length] ?? [x0, y0];
    sum += Math.hypot(x1 - x0, y1 - y0);
  }
  return sum;
}

function boxOf(ring: Ring): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of ring) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

function near<T extends { polys: Array<Polygon> }>(
  features: Array<T>,
  around: Box,
): Array<Located<T>> {
  const out: Array<Located<T>> = [];
  for (const feature of features) {
    const box = boxOf(feature.polys.flatMap((polygon) => polygon[0] ?? []));
    if (
      box.maxX >= around.minX &&
      box.minX <= around.maxX &&
      box.maxY >= around.minY &&
      box.minY <= around.maxY
    ) {
      out.push({ feature, box });
    }
  }
  return out;
}

/** Even-odd test over every ring (outer + holes) of one polygon. */
function inPolygon(polygon: Polygon, x: number, y: number): boolean {
  let inside = false;
  for (const ring of polygon) {
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
      const [xi, yi] = ring[index] ?? [0, 0];
      const [xj, yj] = ring[previous] ?? [0, 0];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Index of the feature containing (x, y), trying `hint` first; -1 if none. */
function indexContaining<T extends { polys: Array<Polygon> }>(
  located: Array<Located<T>>,
  x: number,
  y: number,
  hint: number,
): number {
  const contains = (index: number) => {
    const entry = located[index];
    if (!entry) {
      return false;
    }
    const { box, feature } = entry;
    return (
      x >= box.minX &&
      x <= box.maxX &&
      y >= box.minY &&
      y <= box.maxY &&
      feature.polys.some((polygon) => inPolygon(polygon, x, y))
    );
  };
  if (hint >= 0 && contains(hint)) {
    return hint;
  }
  for (let index = 0; index < located.length; index++) {
    if (index !== hint && contains(index)) {
      return index;
    }
  }
  return -1;
}

/** Sorted y where the vertical line at x crosses the rings' edges, into `out`. */
function crossingsAt(rings: Array<Ring>, x: number, out: Array<number>): void {
  out.length = 0;
  for (const ring of rings) {
    // Hot loop (runs per lattice column of every lot): plain indexing.
    let previous = ring.at(-1);
    for (const point of ring) {
      if (previous && previous[0] > x !== point[0] > x) {
        out.push(
          previous[1] +
            ((x - previous[0]) * (point[1] - previous[1])) / (point[0] - previous[0]),
        );
      }
      previous = point;
    }
  }
  if (out.length > 2) {
    out.sort((a, b) => a - b);
  } else if (out.length === 2 && (out[0] ?? 0) > (out[1] ?? 0)) {
    out.reverse();
  }
}

/**
 * Lattice points (spacing `step`, centred in `box`) inside the rings
 * (even-odd, so holes count as outside): one column at a time, filled
 * between the rings' crossings.
 */
function forEachInsidePoint(
  rings: Array<Ring>,
  box: Box,
  step: number,
  visit: (x: number, y: number) => void,
): void {
  const columns = Math.max(1, Math.floor((box.maxX - box.minX) / step));
  const rows = Math.max(1, Math.floor((box.maxY - box.minY) / step));
  const x0 = box.minX + (box.maxX - box.minX - columns * step) / 2 + step / 2;
  const y0 = box.minY + (box.maxY - box.minY - rows * step) / 2 + step / 2;
  const crossings: Array<number> = [];
  for (let column = 0; column < columns; column++) {
    const x = x0 + column * step;
    crossingsAt(rings, x, crossings);
    for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
      const low = crossings[pair] ?? 0;
      const high = crossings[pair + 1] ?? 0;
      for (let row = Math.max(0, Math.ceil((low - y0) / step)); row < rows; row++) {
        const y = y0 + row * step;
        if (y >= high) {
          break;
        }
        visit(x, y);
      }
    }
  }
}

/** Points every ≤ `step` metres along the ring's edges, corners included. */
function forEachEdgePoint(
  ring: Ring,
  step: number,
  visit: (x: number, y: number) => void,
): void {
  for (const [index, [x0, y0]] of ring.entries()) {
    const [x1, y1] = ring[(index + 1) % ring.length] ?? [x0, y0];
    const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let piece = 0; piece < pieces; piece++) {
      visit(x0 + ((x1 - x0) * piece) / pieces, y0 + ((y1 - y0) * piece) / pieces);
    }
  }
}

function chunksOf(ring: Ring, owner: number): Array<Chunk> {
  const chunks: Array<Chunk> = [];
  for (let start = 0; start < ring.length; start += CHUNK_SEGMENTS) {
    const points: Array<number> = [];
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const end = Math.min(start + CHUNK_SEGMENTS, ring.length);
    for (let index = start; index <= end; index++) {
      const [x, y] = ring[index % ring.length] ?? [0, 0];
      points.push(x, y);
      box.minX = Math.min(box.minX, x);
      box.minY = Math.min(box.minY, y);
      box.maxX = Math.max(box.maxX, x);
      box.maxY = Math.max(box.maxY, y);
    }
    chunks.push({ ...box, owner, points });
  }
  return chunks;
}

/**
 * Edge chunks bucketed in a uniform grid of about one chunk per cell, so a
 * nearest-edge search looks at nearby cells first, ring by ring.
 */
class EdgeIndex {
  private readonly cell: number;
  private readonly minX: number;
  private readonly minY: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: Array<Array<number>>;
  private readonly seen: Int32Array;
  private readonly chunks: Array<Chunk>;
  private stamp = 0;

  constructor(chunks: Array<Chunk>) {
    this.chunks = chunks;
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const chunk of chunks) {
      box.minX = Math.min(box.minX, chunk.minX);
      box.minY = Math.min(box.minY, chunk.minY);
      box.maxX = Math.max(box.maxX, chunk.maxX);
      box.maxY = Math.max(box.maxY, chunk.maxY);
    }
    const width = Math.max(0, box.maxX - box.minX);
    const height = Math.max(0, box.maxY - box.minY);
    const count = Math.max(1, chunks.length);
    // ≤ ~3 × chunk count cells, even for a long thin bbox.
    this.cell = Math.max(
      Math.sqrt((width * height) / count),
      Math.max(width, height) / count,
      MIN_GRID_STEP_M,
    );
    this.minX = box.minX;
    this.minY = box.minY;
    this.columns = Math.floor(width / this.cell) + 1;
    this.rows = Math.floor(height / this.cell) + 1;
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
    this.seen = new Int32Array(chunks.length);
    for (const [index, chunk] of chunks.entries()) {
      const [c0, r0] = this.cellOf(chunk.minX, chunk.minY);
      const [c1, r1] = this.cellOf(chunk.maxX, chunk.maxY);
      for (let column = c0; column <= c1; column++) {
        for (let row = r0; row <= r1; row++) {
          this.cells[row * this.columns + column]?.push(index);
        }
      }
    }
  }

  private cellOf(x: number, y: number): [number, number] {
    return [
      Math.floor((x - this.minX) / this.cell),
      Math.floor((y - this.minY) / this.cell),
    ];
  }

  /**
   * Distance from (x, y) to the nearest edge, skipping `skipOwner`'s
   * chunks. Returns early once an edge within `goodEnough` is found.
   */
  nearest(x: number, y: number, skipOwner?: number, goodEnough = 0): number {
    this.stamp += 1;
    const [cx, cy] = this.cellOf(x, y);
    const maxRing = Math.max(
      Math.abs(cx),
      Math.abs(cx - this.columns + 1),
      Math.abs(cy),
      Math.abs(cy - this.rows + 1),
    );
    let best = Infinity;
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let column = cx - ring; column <= cx + ring; column++) {
        if (column < 0 || column >= this.columns) {
          continue;
        }
        const edgeRow = Math.abs(column - cx) === ring;
        for (let row = cy - ring; row <= cy + ring; row += edgeRow ? 1 : 2 * ring) {
          if (row >= 0 && row < this.rows) {
            best = this.scanCell(row * this.columns + column, x, y, best, skipOwner);
          }
          if (ring === 0) {
            break;
          }
        }
      }
      // Cells beyond this ring are at least `ring` cells away.
      if (best <= goodEnough || best <= ring * this.cell) {
        return best;
      }
    }
    return best;
  }

  private scanCell(
    cellIndex: number,
    x: number,
    y: number,
    best: number,
    skipOwner: number | undefined,
  ): number {
    for (const index of this.cells[cellIndex] ?? []) {
      const chunk = this.chunks[index];
      if (!chunk || this.seen[index] === this.stamp || chunk.owner === skipOwner) {
        continue;
      }
      this.seen[index] = this.stamp;
      const dx = Math.max(chunk.minX - x, 0, x - chunk.maxX);
      const dy = Math.max(chunk.minY - y, 0, y - chunk.maxY);
      if (dx * dx + dy * dy >= best * best) {
        continue;
      }
      const { points } = chunk;
      for (let at = 0; at + 3 < points.length; at += 2) {
        best = Math.min(
          best,
          segmentDistance(
            x,
            y,
            points[at] ?? 0,
            points[at + 1] ?? 0,
            points[at + 2] ?? 0,
            points[at + 3] ?? 0,
          ),
        );
      }
    }
    return best;
  }
}

function segmentDistance(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSquared));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
