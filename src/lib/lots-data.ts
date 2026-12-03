/**
 * Loader for the committed SLA lot + URA land-use cells (public/data/lots/,
 * built by scripts/build-sg-lots.mjs; shapes in lots-types.ts). Fetches only the 1 km cells a bbox touches.
 */

import type { LotFeature, Polygon, Ring, ZoneFeature } from "./lots-types";

interface LotsDataset {
  id: string;
  name: string;
  /** data.gov.sg lastUpdatedAt, as published. */
  lastUpdated: string;
  count: number;
}

export interface LotsIndex {
  version: number;
  cellSizeM: number;
  /** YYYY-MM-DD the data was downloaded (for the open-data notice). */
  accessed: string;
  licenceUrl: string;
  datasets: { lots: LotsDataset; landuse: LotsDataset };
  /** Features left out because they lie wholly outside the SG SVY21 range. */
  skipped: Array<{ dataset: "lots" | "landuse"; k: string; reason: string }>;
  /** Features that lost rings with < 3 distinct cm corners; `vanished` = nothing left. */
  dropped: Array<{ dataset: "lots" | "landuse"; k: string; rings: number; vanished: boolean }>;
  /** Cell keys `${floor(E/size)}_${floor(N/size)}` that hold features. */
  cells: { lots: Array<string>; landuse: Array<string> };
}

/** [minE, minN, maxE, maxN], SVY21 metres. */
export type SvyBbox = readonly [number, number, number, number];

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** Most cells one call may request (a 10 × 10 km area). */
const MAX_CELLS = 100;

interface CellFile {
  f: Array<{
    k: string;
    p: Array<Array<Array<number>>>;
    lu?: string;
    gpr?: string | null;
    t?: string | null;
  }>;
}

const baseUrl = `${import.meta.env.BASE_URL}data/lots/`;

async function getJson<T>(url: string, fetcher: Fetcher, init?: RequestInit): Promise<T | undefined> {
  try {
    const response = await fetcher(url, init);
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function loadLotsIndex(
  fetcher: Fetcher = fetch,
): Promise<LotsIndex | "unavailable"> {
  // Revalidate the index so it never disagrees with refreshed cells (cells carry ?v=).
  return (await getJson<LotsIndex>(`${baseUrl}index.json`, fetcher, { cache: "no-cache" })) ?? "unavailable";
}

/** Whole-cm ring, first point absolute then deltas → metres. */
function decodeRing(values: Array<number>): Ring {
  const ring: Ring = [];
  let east = 0;
  let north = 0;
  for (let index = 0; index + 1 < values.length; index += 2) {
    east += values[index] ?? 0;
    north += values[index + 1] ?? 0;
    ring.push([east / 100, north / 100]);
  }
  return ring;
}

const decodePolys = (p: CellFile["f"][number]["p"]): Array<Polygon> =>
  p.map((polygon) => polygon.map((ring) => decodeRing(ring)));

/**
 * The lots of one 1 km cell (`key` = "E_N"), for the map's Lots layer. An
 * unlisted cell holds nothing (no request); a listed cell that fails to load
 * or is malformed gives "unavailable".
 */
export async function loadLotCell(
  key: string,
  index: LotsIndex,
  fetcher: Fetcher = fetch,
): Promise<Array<LotFeature> | "unavailable"> {
  if (!index.cells.lots.includes(key)) {
    return [];
  }
  const cell = await getJson<CellFile>(`${baseUrl}l_${key}.json?v=${index.accessed}`, fetcher);
  if (!Array.isArray(cell?.f)) {
    return "unavailable";
  }
  return cell.f.map((f) => ({ k: f.k, polys: decodePolys(f.p) }));
}

/**
 * Lots and land-use zones in the cells `bbox` touches, each once (by `k`).
 * Unlisted cells hold nothing (sea); a listed cell that fails to load or is
 * malformed, a missing index, a non-finite bbox or one over MAX_CELLS cells
 * gives "unavailable".
 */
export async function loadCells(
  bbox: SvyBbox,
  fetcher: Fetcher = fetch,
  index?: LotsIndex,
): Promise<{ lots: Array<LotFeature>; zones: Array<ZoneFeature> } | "unavailable"> {
  if (!bbox.every((value) => Number.isFinite(value))) {
    return "unavailable";
  }
  const lotsIndex = index ?? (await loadLotsIndex(fetcher));
  if (lotsIndex === "unavailable") {
    return "unavailable";
  }
  const size = lotsIndex.cellSizeM;
  const columns = Math.floor(bbox[2] / size) - Math.floor(bbox[0] / size) + 1;
  const rows = Math.floor(bbox[3] / size) - Math.floor(bbox[1] / size) + 1;
  if (columns * rows > MAX_CELLS) {
    return "unavailable";
  }
  const touched: Array<string> = [];
  for (let east = Math.floor(bbox[0] / size); east <= Math.floor(bbox[2] / size); east++) {
    for (let north = Math.floor(bbox[1] / size); north <= Math.floor(bbox[3] / size); north++) {
      touched.push(`${east}_${north}`);
    }
  }
  const load = (prefix: string, listed: Array<string>) =>
    Promise.all(
      touched
        .filter((key) => listed.includes(key))
        .map((key) =>
          getJson<CellFile>(`${baseUrl}${prefix}_${key}.json?v=${lotsIndex.accessed}`, fetcher),
        ),
    );
  const [lotCells, zoneCells] = await Promise.all([
    load("l", lotsIndex.cells.lots),
    load("u", lotsIndex.cells.landuse),
  ]);
  if ([...lotCells, ...zoneCells].some((cell) => !Array.isArray(cell?.f))) {
    return "unavailable";
  }
  const lots = new Map<string, LotFeature>();
  for (const f of lotCells.flatMap((cell) => cell?.f ?? [])) {
    if (!lots.has(f.k)) {
      lots.set(f.k, { k: f.k, polys: decodePolys(f.p) });
    }
  }
  const zones = new Map<string, ZoneFeature>();
  for (const f of zoneCells.flatMap((cell) => cell?.f ?? [])) {
    if (!zones.has(f.k)) {
      zones.set(f.k, { k: f.k, polys: decodePolys(f.p), lu: f.lu ?? "", gpr: f.gpr ?? null, t: f.t ?? null });
    }
  }
  return { lots: [...lots.values()], zones: [...zones.values()] };
}
