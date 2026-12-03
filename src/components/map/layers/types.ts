// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * Layer registry types.
 *
 * Each basemap is one `BasemapDef` object that owns everything the map
 * needs to know about it: its style contribution (source + layer spec)
 * plus its UI label. Adding a basemap is a new entry in `registry.ts` —
 * no edits to `style.ts`, `LayersPanel`, or the toggle hook.
 */

import type { LayerSpecification, SourceSpecification } from "maplibre-gl";

/**
 * A basemap: a raster tile source. Exactly one basemap is visible at a
 * time (radio group).
 */
export interface BasemapDef {
  readonly id: string;
  readonly label: string;
  /** Source spec injected into the MapLibre style at startup. */
  readonly source: SourceSpecification;
  /** Layer spec — its `id` is the target of visibility toggles. */
  readonly layer: LayerSpecification;
}
