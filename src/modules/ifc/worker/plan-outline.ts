import { polygonArea, polygonContains } from "d3-polygon";

/** Corners closer than this (metres) in plan are the same corner. */
const WELD_M = 1e-3;

/**
 * Real plan outline of a mesh (not its convex hull: an L stays an L).
 *
 * `triangles`: flat corners in the IFC frame (Z up, metres), 9 numbers per
 * triangle. Keeps the triangles facing up (normal z > 0.5), or, when there
 * are none, those facing down; welds corners by plan position (1 mm); the
 * outline edges are the ones no kept triangle runs the other way (kept
 * triangles all turn the same way, so an inner edge is run both ways). So
 * solids repeated, stacked or side by side give one outline. The edges are
 * chained into rings and the ring with the largest area is returned, without
 * straight-through corners. Null when no ring of 3+ corners can be built.
 */
export function planOutline(
  triangles: ArrayLike<number>,
): Array<{ x: number; y: number }> | null {
  let best: Ring | null = null;
  let bestArea = 0;
  for (const ring of planRings(triangles)) {
    const area = ringArea(ring);
    if (area > bestArea) {
      best = ring;
      bestArea = area;
    }
  }
  return best;
}

type Ring = Array<{ x: number; y: number }>;

/**
 * Every plan outline ring of a mesh (same rules as `planOutline`), grouped
 * into polygons: `[outer, ...holes]`. Outer rings run counter-clockwise,
 * holes (a courtyard) clockwise. An outer ring directly inside another one
 * is a solid stacked on a bigger one: it adds nothing, nor does what is in
 * it. Separate pieces stay separate. Empty when no ring of 3+ corners can be
 * built.
 */
export function planPolygons(triangles: ArrayLike<number>): Array<Array<Ring>> {
  const rings = planRings(triangles)
    .map((ring) => ({ ring, area: ringArea(ring) }))
    .filter(({ area }) => area > 0)
    .toSorted((a, b) => b.area - a.area);
  const polygons: Array<Array<Ring>> = [];
  // Per ring: its polygon, or null when it adds nothing.
  const polygonOf = new Map<Ring, Array<Ring> | null>();
  for (const [index, { ring }] of rings.entries()) {
    const probe = ring[0];
    const around = rings.slice(0, index).filter(
      ({ ring: other }) =>
        probe !== undefined &&
        polygonContains(
          other.map((p) => [p.x, p.y]),
          [probe.x, probe.y],
        ),
    );
    const parent = around.at(-1)?.ring; // smallest enclosing ring
    const parentPolygon = parent ? polygonOf.get(parent) : undefined;
    if (parentPolygon === null) {
      polygonOf.set(ring, null);
    } else if (isHole(ring)) {
      parentPolygon?.push(ring);
      polygonOf.set(ring, parentPolygon ?? null);
    } else if (parent && !isHole(parent)) {
      polygonOf.set(ring, null);
    } else {
      const polygon = [ring];
      polygons.push(polygon);
      polygonOf.set(ring, polygon);
    }
  }
  return polygons;
}

/** Clockwise (d3's area is positive then, with y up). */
function isHole(ring: Ring): boolean {
  return polygonArea(ring.map((p) => [p.x, p.y])) > 0;
}

function ringArea(ring: Ring): number {
  return Math.abs(polygonArea(ring.map((p) => [p.x, p.y])));
}

/** All closed outline rings (3+ corners, straight-through corners dropped). */
function planRings(triangles: ArrayLike<number>): Array<Ring> {
  const up: Array<number> = [];
  const down: Array<number> = [];
  for (let index = 0; index + 8 < triangles.length; index += 9) {
    const c = Array.from({ length: 9 }, (_, k) => triangles[index + k] ?? 0);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = c as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length === 0 || !Number.isFinite(length)) {
      continue;
    }
    if (nz / length > 0.5) {
      up.push(index);
    } else if (nz / length < -0.5) {
      down.push(index);
    }
  }
  const kept = up.length > 0 ? up : down;

  // Weld corners by plan position; keep the first-seen coordinates. The
  // neighbouring cells count too: at x.5 mm float noise picks either one.
  const corners: Array<Corner> = [];
  const cells = new Map<string, Array<Corner>>();
  const cornerAt = (x: number, y: number): Corner => {
    const column = Math.round(x / WELD_M);
    const row = Math.round(y / WELD_M);
    for (const right of [0, -1, 1]) {
      for (const above of [0, -1, 1]) {
        const near = cells
          .get(`${column + right},${row + above}`)
          ?.find((c) => Math.hypot(c.x - x, c.y - y) < WELD_M);
        if (near) {
          return near;
        }
      }
    }
    const corner = { id: corners.length, x, y };
    corners.push(corner);
    // One cell can hold two corners: its diagonal is longer than 1 mm.
    const cell = `${column},${row}`;
    cells.set(cell, [...(cells.get(cell) ?? []), corner]);
    return corner;
  };

  // Directed edges, counter-clockwise around every kept triangle.
  const whole: Array<[Corner, Corner]> = [];
  for (const index of kept) {
    const [a, p, q] = [0, 3, 6].map((k) =>
      cornerAt(triangles[index + k] ?? 0, triangles[index + k + 1] ?? 0),
    ) as [Corner, Corner, Corner];
    if (a !== p && p !== q && q !== a) {
      const [b, c] = up.length > 0 ? [p, q] : [q, p];
      whole.push([a, b], [b, c], [c, a]);
    }
  }

  // Split at every corner that lies on them, so solids that share only part
  // of a side meet edge to edge; each piece once. Not where two triangles
  // share the whole side: that isn't outline, and splitting a sliver's side at
  // its own third corner would cancel the sliver's other two.
  const wholeKeys = new Set(whole.map(([a, b]) => edgeKey(a, b)));
  const byX = corners.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const edges = new Map<string, [Corner, Corner]>();
  for (const [a, b] of whole) {
    if (wholeKeys.has(edgeKey(b, a))) {
      continue;
    }
    const path = [a, ...cornersOn(a, b, byX), b];
    for (const [index, to] of path.entries()) {
      const from = path[index - 1];
      if (from) {
        edges.set(edgeKey(from, to), [from, to]);
      }
    }
  }

  // Outline edges, by start corner.
  const outgoing = new Map<Corner, Array<Corner>>();
  for (const [a, b] of edges.values()) {
    if (!edges.has(edgeKey(b, a))) {
      const list = outgoing.get(a) ?? [];
      list.push(b);
      outgoing.set(a, list);
    }
  }

  // Walk from the leftmost corners (always on the outside), keeping to the
  // outside where there is a choice.
  const rings: Array<Ring> = [];
  for (const start of byX) {
    while ((outgoing.get(start)?.length ?? 0) > 0) {
      const path: Array<Corner> = [];
      let current: Corner | undefined = start;
      while (current !== undefined) {
        // Back at a corner of the path: that loop is a ring (two outlines
        // that meet at a corner stay two rings).
        const seenAt = path.indexOf(current);
        if (seenAt !== -1) {
          const points = dropStraightCorners(
            path.splice(seenAt).map(({ x, y }) => ({ x, y })),
          );
          if (points.length >= 3) {
            rings.push(points);
          }
        }
        const from = path.at(-1) ?? { x: current.x, y: current.y + 1 };
        path.push(current);
        current = takeOutermost(from, current, outgoing.get(current) ?? []);
      }
    }
  }
  return rings;
}

interface Corner {
  id: number;
  x: number;
  y: number;
}

function edgeKey(from: Corner, to: Corner): string {
  return `${from.id}|${to.id}`;
}

/** The corners strictly between `a` and `b` on their line, from a to b. */
function cornersOn(
  a: Corner,
  b: Corner,
  byX: ReadonlyArray<Corner>,
): Array<Corner> {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const along = (c: Corner) => ((c.x - a.x) * dx + (c.y - a.y) * dy) / length;
  const maxX = Math.max(a.x, b.x) + WELD_M;
  const minX = Math.min(a.x, b.x) - WELD_M;
  // First corner at or right of minX.
  let low = 0;
  let high = byX.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((byX[middle]?.x ?? 0) < minX) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const on: Array<Corner> = [];
  for (let index = low; index < byX.length; index++) {
    const c = byX[index];
    if (!c || c.x > maxX) {
      break;
    }
    const away = Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx) / length;
    if (
      c !== a &&
      c !== b &&
      away < WELD_M &&
      along(c) > 0 &&
      along(c) < length
    ) {
      on.push(c);
    }
  }
  return on.toSorted((p, q) => along(p) - along(q));
}

/** Removes and returns the way on that turns most to the right. */
function takeOutermost(
  from: { x: number; y: number },
  at: Corner,
  ways: Array<Corner>,
): Corner | undefined {
  const ux = at.x - from.x;
  const uy = at.y - from.y;
  const turn = (to: Corner) => {
    const vx = to.x - at.x;
    const vy = to.y - at.y;
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  };
  const [best] = ways.toSorted((p, q) => turn(p) - turn(q));
  if (best) {
    ways.splice(ways.indexOf(best), 1);
  }
  return best;
}

/** Drop corners that lie on the line between their neighbours (within 1 mm). */
function dropStraightCorners(
  ring: Array<{ x: number; y: number }>,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (const [index, p] of ring.entries()) {
    const previous = out.at(-1) ?? ring.at(-1);
    // The first corner may be dropped already: close on the first one kept.
    const next = ring[index + 1] ?? out[0];
    if (!previous || !next) {
      continue;
    }
    const span = Math.hypot(next.x - previous.x, next.y - previous.y);
    const cross =
      (p.x - previous.x) * (next.y - previous.y) -
      (p.y - previous.y) * (next.x - previous.x);
    if (span > 0 && Math.abs(cross) / span < WELD_M) {
      continue;
    }
    out.push(p);
  }
  return out;
}
