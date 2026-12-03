import { polygonArea, polygonContains } from "d3-polygon";

/** Corners closer than this (metres) in plan are the same corner. */
const WELD_M = 1e-3;

/**
 * Real plan outline of a mesh (not its convex hull: an L stays an L).
 *
 * `triangles`: flat corners in the IFC frame (Z up, metres), 9 numbers per
 * triangle. Keeps the triangles facing up (normal z > 0.5), or, when there
 * are none, those facing down; welds corners by plan position (1 mm); the
 * outline edges are the ones used by exactly one kept triangle. They are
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
 * into polygons: `[outer, ...holes]`. A ring inside an odd number of other
 * rings is a hole of the smallest ring around it (a courtyard); otherwise it
 * starts its own polygon, so separate pieces stay separate. Empty when no
 * ring of 3+ corners can be built.
 */
export function planPolygons(triangles: ArrayLike<number>): Array<Array<Ring>> {
  const rings = planRings(triangles)
    .map((ring) => ({ ring, area: ringArea(ring) }))
    .filter(({ area }) => area > 0)
    .toSorted((a, b) => b.area - a.area);
  const polygons: Array<Array<Ring>> = [];
  const polygonOf = new Map<Ring, Array<Ring>>();
  for (const [index, { ring }] of rings.entries()) {
    const probe = ring[0];
    const around = rings
      .slice(0, index)
      .filter(
        ({ ring: other }) =>
          probe !== undefined &&
          polygonContains(
            other.map((p) => [p.x, p.y]),
            [probe.x, probe.y],
          ),
      );
    const parent = around.at(-1)?.ring; // smallest enclosing ring
    if (parent && around.length % 2 === 1) {
      polygonOf.get(parent)?.push(ring);
    } else {
      const polygon = [ring];
      polygons.push(polygon);
      polygonOf.set(ring, polygon);
    }
  }
  return polygons;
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

  // Weld corners by plan position; keep the first-seen coordinates.
  const corners = new Map<string, { x: number; y: number }>();
  const keyOf = (x: number, y: number): string => {
    const key = `${Math.round(x / WELD_M)},${Math.round(y / WELD_M)}`;
    if (!corners.has(key)) {
      corners.set(key, { x, y });
    }
    return key;
  };

  // Directed edges in triangle winding; count each undirected edge.
  const edges: Array<[string, string]> = [];
  const uses = new Map<string, number>();
  for (const index of kept) {
    const t = [0, 1, 2].map((k) =>
      keyOf(triangles[index + 3 * k] ?? 0, triangles[index + 3 * k + 1] ?? 0),
    ) as [string, string, string];
    if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) {
      continue;
    }
    for (const [a, b] of [
      [t[0], t[1]],
      [t[1], t[2]],
      [t[2], t[0]],
    ] as const) {
      edges.push([a, b]);
      const key = undirected(a, b);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }

  // Outline edges, by start corner.
  const outgoing = new Map<string, Array<string>>();
  for (const [a, b] of edges) {
    if (uses.get(undirected(a, b)) === 1) {
      const list = outgoing.get(a) ?? [];
      list.push(b);
      outgoing.set(a, list);
    }
  }

  const rings: Array<Ring> = [];
  for (const start of outgoing.keys()) {
    while ((outgoing.get(start)?.length ?? 0) > 0) {
      const ring = [start];
      let current = outgoing.get(start)?.pop();
      while (current !== undefined && current !== start) {
        ring.push(current);
        current = outgoing.get(current)?.pop();
      }
      if (current !== start) {
        continue; // open chain: not a ring
      }
      const points = dropStraightCorners(
        ring.map((key) => corners.get(key) ?? { x: 0, y: 0 }),
      );
      if (points.length >= 3) {
        rings.push(points);
      }
    }
  }
  return rings;
}

function undirected(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Drop corners that lie on the line between their neighbours (within 1 mm). */
function dropStraightCorners(
  ring: Array<{ x: number; y: number }>,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (const [index, p] of ring.entries()) {
    const previous = out.at(-1) ?? ring.at(-1);
    const next = ring[(index + 1) % ring.length];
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
