// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * Flat registry consumed by `style.ts`, `LayersPanel`, and
 * `useMapLayers`. The order of `BASEMAPS` sets the default (first entry
 * is visible at startup).
 */

import {
  MAPTERHORN_SOURCE_ID,
  MAPTERHORN_TERRAIN,
  OPENTOPOMAP,
  OSM,
} from "./global";
import {
  ONEMAP_DEFAULT,
  ONEMAP_GREY,
  ONEMAP_LANDLOT,
  ONEMAP_NIGHT,
} from "./sg-onemap";

export { ONEMAP_NIGHT } from "./sg-onemap";
import type { BasemapDef } from "./types";

export const BASEMAPS: ReadonlyArray<BasemapDef> = [
  ONEMAP_DEFAULT,
  ONEMAP_GREY,
  ONEMAP_LANDLOT,
  OSM,
  OPENTOPOMAP,
];

/** Every basemap in the MapLibre style: the picker's list plus OneMap Night,
 *  which the dark theme shows in place of OneMap Default. */
export const STYLE_BASEMAPS: ReadonlyArray<BasemapDef> = [
  ...BASEMAPS,
  ONEMAP_NIGHT,
];

export const TERRAIN = {
  sourceId: MAPTERHORN_SOURCE_ID,
  source: MAPTERHORN_TERRAIN,
} as const;

export type BasemapId = string;

export const DEFAULT_BASEMAP_ID: BasemapId = BASEMAPS[0]?.id ?? "osm";

/** The basemap actually shown: OneMap Default turns into OneMap Night in the
 *  dark theme; any other pick is shown as is. */
export function effectiveBasemap(
  selected: BasemapId,
  theme: "light" | "dark",
): BasemapId {
  return selected === ONEMAP_DEFAULT.id && theme === "dark"
    ? ONEMAP_NIGHT.id
    : selected;
}

/** The basemap the map starts with: the default, as the theme shows it. */
export function startupBasemapId(theme: "light" | "dark"): BasemapId {
  return effectiveBasemap(DEFAULT_BASEMAP_ID, theme);
}
