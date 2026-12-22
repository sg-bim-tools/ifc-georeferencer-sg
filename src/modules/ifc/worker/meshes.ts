// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { IFCSPACE } from "web-ifc";
import {
  type PlacedGeometry,
  streamPlacedGeometries,
  streamPlacedGeometriesOfTypes,
  transformDirectionToIfcFrame,
  transformPositionToIfcFrame,
} from "./placed-geometries";

/**
 * Raw mesh data, ready to feed into a THREE.BufferGeometry on the main thread.
 * Vertices are already transformed into the IFC's local coordinate frame
 * (placed.flatTransformation baked in), so the renderer only has to place the
 * whole model via Helmert + MercatorCoordinate.
 */
export interface MeshExtract {
  positions: Float32Array;
  /**
   * Per-vertex normals from web-ifc, transformed by the rotation portion of
   * `placed.flatTransformation` and put into the same Z-up frame as positions.
   * web-ifc emits face-flat normals at hard edges (duplicated vertices) and
   * smooth normals on curved surfaces — preserving them keeps architectural
   * edges crisp in Lambert shading. Recomputing via `computeVertexNormals()`
   * would smooth-average across shared corners and turn every wall/slab seam
   * into a soft gradient.
   */
  normals: Float32Array;
  indices: Uint32Array;
  color: [number, number, number, number];
  /** IfcSpace volumes render semi-transparent so rooms don't occlude each other. */
  isSpace: boolean;
  /** web-ifc line type (e.g. IFCWALL, IFCROOF). Used for class-based default colouring when the file has no surface styles. */
  ifcClass: number;
}

/** Above this many vertices, building twice beats holding the meshes. */
const KEEP_MAX_VERTICES = 2_000_000;

/** Meshes the ground-floor hull already built, for the 3D view to reuse. */
let kept: { modelID: number; meshes: Array<MeshExtract> } | null = null;

/** Collects the meshes of a full `streamPlacedGeometries` pass. */
export function meshKeeper(modelID: number): {
  add: (placed: PlacedGeometry) => void;
  done: () => void;
} {
  let vertices = 0;
  let meshes: Array<MeshExtract> = [];
  return {
    add(placed) {
      vertices += placed.vertices.length / 6;
      if (vertices <= KEEP_MAX_VERTICES) {
        emitMesh(placed, meshes);
      } else {
        meshes = [];
      }
    },
    done() {
      if (vertices <= KEEP_MAX_VERTICES) {
        kept = { modelID, meshes };
      }
    },
  };
}

/** Call when the open model's placements change, or it closes. */
export function dropKeptMeshes(): void {
  kept = null;
}

export async function extractMeshes(
  modelID: number,
): Promise<Array<MeshExtract>> {
  const reused = kept?.modelID === modelID ? kept.meshes : null;
  kept = null;
  const out: Array<MeshExtract> = reused ?? [];

  // Two passes: the default `StreamAllMeshes` skips IFCSPACE (and other
  // non-physical types like IFCOPENINGELEMENT) via a WASM-side filter, so a
  // spaces-only "Ruimtelijke Elementen" export would otherwise have nothing
  // to draw. A second pass with explicit types picks them up.
  if (!reused) {
    await streamPlacedGeometries(modelID, (placed) => {
      emitMesh(placed, out);
    });
  }
  await streamPlacedGeometriesOfTypes(modelID, [IFCSPACE], (placed) => {
    emitMesh(placed, out);
  });

  return out;
}

function emitMesh(
  { ifcClass, matrix, vertices, indices, color }: PlacedGeometry,
  out: Array<MeshExtract>,
): void {
  const vertexCount = vertices.length / 6;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  for (let index = 0; index < vertexCount; index++) {
    // Per-vertex reads into a Float32Array of unknown length. The stride
    // invariant (length % 6 === 0, index < vertexCount) isn't visible to
    // TS under noUncheckedIndexedAccess, and an allocation-free narrowing
    // isn't possible in a hot loop — so assert directly.
    /* eslint-disable @typescript-eslint/no-non-null-assertion */
    const x = vertices[index * 6]!;
    const y = vertices[index * 6 + 1]!;
    const z = vertices[index * 6 + 2]!;
    const nx = vertices[index * 6 + 3]!;
    const ny = vertices[index * 6 + 4]!;
    const nz = vertices[index * 6 + 5]!;
    /* eslint-enable @typescript-eslint/no-non-null-assertion */
    transformPositionToIfcFrame(matrix, x, y, z, positions, index * 3);
    transformDirectionToIfcFrame(matrix, nx, ny, nz, normals, index * 3);
  }

  // Copy indices into a fresh Uint32Array backed by its own buffer so
  // Comlink can clone it across the worker boundary cleanly (the WASM
  // view is a live window into the heap).
  const indexOut = new Uint32Array(indices.length);
  indexOut.set(indices);

  out.push({
    positions,
    normals,
    indices: indexOut,
    color: [color.x, color.y, color.z, color.w],
    isSpace: ifcClass === IFCSPACE,
    ifcClass,
  });
}
