import { useEffect, useMemo, useRef, useState } from "react";
import { matchLot } from "#lib/lot-match";
import {
  loadCells,
  loadLotsIndex,
  type LotsIndex,
  type SvyBbox,
} from "#lib/lots-data";
import type {
  LotFeature,
  LotMatch,
  LotMatchStatus,
  Polygon,
  Ring,
  ZoneFeature,
} from "#lib/lots-types";
import type { CrsDef } from "#modules/crs";
import { applyHelmert, type HelmertParams } from "#modules/helmert/solve";
import type { FootprintOutline, FootprintSource } from "#modules/ifc/worker";

/** Recompute this long after the last placement change (plan decision 7). */
const DEBOUNCE_MS = 200;
/** Lots and zones whose bbox reaches this far past the site are loaded. */
const MARGIN_M = 10;
const SVY21 = 3414;

/** The model's outline in SVY21 metres, with where it came from. */
export interface SvyOutline {
  ring: Ring;
  source: FootprintSource;
  count: number;
}

/** Data dates for the card footer, as published in index.json. */
export interface LotDataDates {
  accessed: string;
  lotsUpdated: string;
  landuseUpdated: string;
}

export type LotResultState = LotMatchStatus | "no-siteboundary";

/** What the Site & lot card shows. */
export type LotCardView =
  | { state: "not-placed" | "loading" | "unavailable" }
  | {
      state: LotResultState;
      match: LotMatch;
      /** Area of the compared outline (SITEBOUNDARY, or the building outline). */
      siteAreaM2: number;
      /** Sum of the site lots' own areas. */
      lotAreaM2: number;
      /** SITEBOUNDARY elements in the model (> 1 → "largest compared"). */
      siteboundaryCount: number;
      dates: LotDataDates;
    };

/** Placed = the active CRS is SVY21 (EPSG:3414) and the Helmert exists. */
export function isPlacedInSvy21(
  crs: CrsDef | null,
  parameters: HelmertParams | null,
): boolean {
  return crs?.code === SVY21 && parameters !== null;
}

/** Local IFC metres → SVY21 metres, straight through the Helmert (no WGS84). */
export function outlineToSvy21(
  ring: ReadonlyArray<{ x: number; y: number }>,
  parameters: HelmertParams,
): Ring {
  return ring.map(({ x, y }) => {
    const out = applyHelmert({ x, y, z: 0 }, parameters);
    return [out.x, out.y];
  });
}

/**
 * The card's view for one outline and the lots / zones around it. Only a
 * SITEBOUNDARY is compared; any other outline still lists the lots and land
 * use under it (plan decision 4).
 */
export function lotCheckView({
  outline,
  data,
  index,
}: {
  outline: SvyOutline;
  data: { lots: Array<LotFeature>; zones: Array<ZoneFeature> } | "unavailable";
  index: LotsIndex;
}): LotCardView {
  if (data === "unavailable") {
    return { state: "unavailable" };
  }
  const match = matchLot(outline.ring, data.lots, data.zones);
  const siteKeys = new Set(
    match.lots.filter((l) => l.role === "site").map((l) => l.lotKey),
  );
  const lotAreaM2 = data.lots
    .filter((l) => siteKeys.has(l.k))
    .reduce((sum, l) => sum + l.polys.reduce((s, p) => s + polygonArea(p), 0), 0);
  return {
    state: outline.source === "SITEBOUNDARY" ? match.status : "no-siteboundary",
    match,
    siteAreaM2: Math.abs(signedArea(outline.ring)),
    lotAreaM2,
    siteboundaryCount: outline.count,
    dates: {
      accessed: index.accessed,
      lotsUpdated: index.datasets.lots.lastUpdated,
      landuseUpdated: index.datasets.landuse.lastUpdated,
    },
  };
}

function signedArea(ring: Ring): number {
  let sum = 0;
  for (const [index, [x0, y0]] of ring.entries()) {
    const [x1, y1] = ring[(index + 1) % ring.length] ?? [x0, y0];
    sum += x0 * y1 - x1 * y0;
  }
  return sum / 2;
}

function polygonArea([outer, ...holes]: Polygon): number {
  const holeArea = holes.reduce((sum, hole) => sum + Math.abs(signedArea(hole)), 0);
  return outer ? Math.abs(signedArea(outer)) - holeArea : 0;
}

function bboxOf(ring: Ring): SvyBbox {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return [
    Math.min(...xs) - MARGIN_M,
    Math.min(...ys) - MARGIN_M,
    Math.max(...xs) + MARGIN_M,
    Math.max(...ys) + MARGIN_M,
  ];
}

/** The 1 km cells a bbox touches, as one key (same cells → reuse the data). */
function cellsKey(bbox: SvyBbox, size: number): string {
  return bbox.map((value) => Math.floor(value / size)).join("_");
}

/**
 * Site & lot check for the open model, following live placement: maps the
 * outline to SVY21 with the effective Helmert, then 200 ms after the last
 * change loads the lot / land-use cells around it and matches. Information
 * only: reads nothing from and writes nothing to the model.
 */
export function useLotCheck({
  outline,
  activeCrs,
  parameters,
}: {
  /** `undefined` while extracting, `null` when the model has none. */
  outline: FootprintOutline | null | undefined;
  activeCrs: CrsDef | null;
  parameters: HelmertParams | null;
}): { view: LotCardView; retry: () => void } {
  const placed = isPlacedInSvy21(activeCrs, parameters);
  const site = useMemo<SvyOutline | null>(
    () =>
      placed && outline && parameters
        ? {
            ring: outlineToSvy21(outline.ring, parameters),
            source: outline.source,
            count: outline.count,
          }
        : null,
    [placed, outline, parameters],
  );
  const [result, setResult] = useState<LotCardView>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const indexRef = useRef<Promise<LotsIndex | "unavailable"> | null>(null);
  const cacheRef = useRef<{
    key: string;
    data: { lots: Array<LotFeature>; zones: Array<ZoneFeature> };
  } | null>(null);

  useEffect(
    function checkAfterPause() {
      if (!site) {
        return;
      }
      const token = { cancelled: false };
      // A call, so TS doesn't narrow it to false across the awaits.
      const cancelled = () => token.cancelled;
      async function check(outlineSvy: SvyOutline) {
        indexRef.current ??= loadLotsIndex();
        const index = await indexRef.current;
        if (cancelled()) {
          return;
        }
        if (index === "unavailable") {
          indexRef.current = null;
          setResult({ state: "unavailable" });
          return;
        }
        const bbox = bboxOf(outlineSvy.ring);
        const key = cellsKey(bbox, index.cellSizeM);
        let data = cacheRef.current?.key === key ? cacheRef.current.data : null;
        if (!data) {
          const loaded = await loadCells(bbox, fetch, index);
          if (cancelled()) {
            return;
          }
          if (loaded === "unavailable") {
            setResult({ state: "unavailable" });
            return;
          }
          cacheRef.current = { key, data: loaded };
          data = loaded;
        }
        setResult(lotCheckView({ outline: outlineSvy, data, index }));
      }
      const timer = globalThis.setTimeout(() => {
        void check(site);
      }, DEBOUNCE_MS);
      return () => {
        token.cancelled = true;
        globalThis.clearTimeout(timer);
      };
    },
    [site, attempt],
  );

  let view: LotCardView = result;
  if (!placed || outline === null) {
    view = { state: "not-placed" };
  } else if (outline === undefined) {
    view = { state: "loading" };
  }
  return {
    view,
    retry: () => {
      setResult({ state: "loading" });
      setAttempt((n) => n + 1);
    },
  };
}
