/**
 * Merge IFC meshes into one buffer set per appearance, so the 3D layer draws
 * a handful of meshes instead of one per IFC product (tens of thousands of
 * draw calls made big models crawl). Plain typed arrays only — no three.js —
 * so it can be unit-tested and stays cheap to import.
 */

import type { XYZ } from "#modules/helmert/solve";
import type { MeshExtract } from "#modules/ifc/worker";
import {
  IFCBEAM,
  IFCBUILDINGELEMENTPROXY,
  IFCCOLUMN,
  IFCCOVERING,
  IFCCURTAINWALL,
  IFCDOOR,
  IFCFURNISHINGELEMENT,
  IFCFURNITURE,
  IFCMEMBER,
  IFCOPENINGELEMENT,
  IFCPLATE,
  IFCRAILING,
  IFCROOF,
  IFCSLAB,
  IFCSTAIR,
  IFCSTAIRFLIGHT,
  IFCWALL,
  IFCWALLSTANDARDCASE,
  IFCWINDOW,
} from "web-ifc";

export type Rgb = [red: number, green: number, blue: number];

/**
 * Fallback colours keyed by IFC line type. Used when web-ifc returns a
 * near-black colour for a mesh — typically because the file has no
 * IfcStyledItem/IfcSurfaceStyle for that product.
 */
const CLASS_COLOURS = new Map<number, Rgb>([
  [IFCWALL, [0.85, 0.78, 0.65]],
  [IFCWALLSTANDARDCASE, [0.85, 0.78, 0.65]],
  [IFCCURTAINWALL, [0.7, 0.85, 0.95]],
  [IFCSLAB, [0.75, 0.75, 0.75]],
  [IFCROOF, [0.66, 0.33, 0.22]],
  [IFCCOVERING, [0.8, 0.8, 0.78]],
  [IFCWINDOW, [0.6, 0.85, 0.95]],
  [IFCDOOR, [0.55, 0.35, 0.18]],
  [IFCCOLUMN, [0.55, 0.55, 0.55]],
  [IFCBEAM, [0.55, 0.4, 0.25]],
  [IFCSTAIR, [0.6, 0.6, 0.6]],
  [IFCSTAIRFLIGHT, [0.6, 0.6, 0.6]],
  [IFCRAILING, [0.35, 0.35, 0.35]],
  [IFCPLATE, [0.65, 0.65, 0.7]],
  [IFCMEMBER, [0.5, 0.5, 0.55]],
  [IFCFURNISHINGELEMENT, [0.55, 0.45, 0.35]],
  [IFCFURNITURE, [0.55, 0.45, 0.35]],
  [IFCOPENINGELEMENT, [0.9, 0.9, 0.9]],
  [IFCBUILDINGELEMENTPROXY, [0.8, 0.8, 0.82]],
]);

const DEFAULT_COLOUR: Rgb = [0.8, 0.8, 0.82];
const SPACE_COLOUR: Rgb = [0.35, 0.65, 0.85];
const SPACE_ALPHA = 0.35;

/**
 * Resolve colour + alpha for a mesh.
 *
 * - IfcSpace volumes render translucent blue so layered rooms read.
 * - Files without IfcStyledItem come back from web-ifc as `(0,0,0,0)` —
 *   both RGB and alpha zero. We detect that as a missing style and fall
 *   back to an opaque class-based palette; using alpha=0 as-is would make
 *   the mesh invisible (notably AC20-FZK-Haus).
 */
export function resolveMeshAppearance(mesh: MeshExtract): {
  color: Rgb;
  alpha: number;
} {
  if (mesh.isSpace) {
    return { color: [...SPACE_COLOUR], alpha: SPACE_ALPHA };
  }

  const [r, g, b, a] = mesh.color;
  const isUnstyled = r + g + b < 0.05;

  if (isUnstyled) {
    const fallback = CLASS_COLOURS.get(mesh.ifcClass) ?? DEFAULT_COLOUR;
    return { color: [...fallback], alpha: 1 };
  }

  return { color: [r, g, b], alpha: a };
}

/**
 * Combined bbox centre of all meshes in local IFC coords; (0,0,0) when
 * there are no vertices (what three.js `Box3.getCenter` gives for an empty box).
 */
export function meshesCentroid(meshes: Array<MeshExtract>): XYZ {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const { positions } of meshes) {
    for (let index = 0; index < positions.length; index += 3) {
      const x = positions[index] ?? 0;
      const y = positions[index + 1] ?? 0;
      const z = positions[index + 2] ?? 0;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (minX > maxX) {
    return { x: 0, y: 0, z: 0 };
  }
  return {
    x: (minX + maxX) * 0.5,
    y: (minY + maxY) * 0.5,
    z: (minZ + maxZ) * 0.5,
  };
}

export interface MeshGroup {
  color: Rgb;
  alpha: number;
  isSpace: boolean;
  /** Positions shifted so `center` is the origin (float32-friendly). */
  positions: Float32Array;
  /** web-ifc normals, copied as-is (never recomputed: keeps hard edges crisp). */
  normals: Float32Array;
  indices: Uint32Array;
}

/**
 * Group meshes by resolved appearance (colour, alpha, isSpace) and
 * concatenate each group's positions (minus `center`), normals and indices
 * (offset by the running vertex count). Groups come out in first-seen order;
 * meshes keep their input order inside a group.
 */
export function mergeMeshes(
  meshes: Array<MeshExtract>,
  center: XYZ,
): Array<MeshGroup> {
  interface Pending {
    color: Rgb;
    alpha: number;
    isSpace: boolean;
    members: Array<MeshExtract>;
  }
  const byKey = new Map<string, Pending>();
  for (const mesh of meshes) {
    const { color, alpha } = resolveMeshAppearance(mesh);
    const key = `${mesh.isSpace ? "s" : "e"}|${color.join(",")}|${alpha}`;
    const pending = byKey.get(key);
    if (pending) {
      pending.members.push(mesh);
    } else {
      byKey.set(key, { color, alpha, isSpace: mesh.isSpace, members: [mesh] });
    }
  }

  return [...byKey.values()].map(({ color, alpha, isSpace, members }) => {
    let floatCount = 0;
    let indexCount = 0;
    for (const mesh of members) {
      floatCount += mesh.positions.length;
      indexCount += mesh.indices.length;
    }
    const positions = new Float32Array(floatCount);
    const normals = new Float32Array(floatCount);
    const indices = new Uint32Array(indexCount);

    let floatOffset = 0;
    let indexOffset = 0;
    for (const mesh of members) {
      const source = mesh.positions;
      for (let index = 0; index < source.length; index += 3) {
        positions[floatOffset + index] = (source[index] ?? 0) - center.x;
        positions[floatOffset + index + 1] = (source[index + 1] ?? 0) - center.y;
        positions[floatOffset + index + 2] = (source[index + 2] ?? 0) - center.z;
      }
      normals.set(mesh.normals, floatOffset);
      const vertexOffset = floatOffset / 3;
      for (let index = 0; index < mesh.indices.length; index++) {
        indices[indexOffset + index] = (mesh.indices[index] ?? 0) + vertexOffset;
      }
      floatOffset += source.length;
      indexOffset += mesh.indices.length;
    }

    return { color, alpha, isSpace, positions, normals, indices };
  });
}
