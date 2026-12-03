/**
 * Shared shapes for the Site & lot check.
 * Part A (lots-data.ts) produces LotFeature / ZoneFeature; Part B
 * (lot-match.ts) consumes them and returns LotMatch.
 *
 * Coordinates are SVY21 (EPSG:3414) metres. A polygon is [outer, ...holes];
 * rings are NOT closed (last point ≠ first point).
 */

export type Ring = Array<[number, number]>;
export type Polygon = Array<Ring>;

/** One SLA cadastral lot. `k` = LOT_KEY, e.g. "MK12-00165T". */
export interface LotFeature {
  k: string;
  polys: Array<Polygon>;
}

/** One URA Master Plan land-use zone. `k` = feature number (as text). */
export interface ZoneFeature {
  k: string;
  polys: Array<Polygon>;
  /** LU_DESC, e.g. "BUSINESS 2". */
  lu: string;
  /** GPR exactly as published: "1.4", "LND", "EVA", "NA", "SDP", or null. */
  gpr: string | null;
  /** LU_TEXT, e.g. "E", or null. */
  t: string | null;
}

export type LotMatchStatus = "matches" | "close" | "differs" | "no-lot";

export interface LotMatch {
  status: LotMatchStatus;
  /** Biggest gap between SITEBOUNDARY and the site lots' outline, metres. Null when no site lot. */
  maxGapM: number | null;
  lots: Array<{
    lotKey: string;
    /** Share of the site's area on this lot, 0–100. */
    siteSharePct: number;
    /** Share of this lot's own area covered by the site, 0–100. */
    lotCoveredPct: number;
    role: "site" | "touches";
  }>;
  zones: Array<{
    luDesc: string;
    gpr: string | null;
    luText: string | null;
    siteSharePct: number;
  }>;
}

/** Card states besides the four match statuses. */
export type LotCardState =
  | LotMatchStatus
  | "no-siteboundary"
  | "not-placed"
  | "loading"
  | "unavailable";
