// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * Drives basemap visibility from the registry. Registry basemaps are
 * present in the MapLibre style from startup and just flip `visibility`;
 * user-added basemaps are added/removed on demand.
 */

import type { Map as MlMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";
import type { CustomBasemap } from "../layers/custom-basemap";
import { STYLE_BASEMAPS, type BasemapId } from "../layers/registry";
import { runWhenMapReady } from "./run-when-map-ready";

interface UseMapLayersArguments {
  basemap: BasemapId;
  /** User-added XYZ raster basemaps. Lifecycle is managed dynamically:
   *  added/removed from the live MapLibre style as this array changes. */
  customBasemaps: ReadonlyArray<CustomBasemap>;
}

/** Prefix for source/layer ids of user-added basemaps; keeps them out of
 *  the namespace of registry layers. */
const CUSTOM_BASEMAP_PREFIX = "custom-basemap-";

function customBasemapLayerId(id: string): string {
  return `${CUSTOM_BASEMAP_PREFIX}${id}`;
}

export function useMapLayers(
  mapRef: RefObject<MlMap | null>,
  { basemap, customBasemaps }: UseMapLayersArguments,
): void {
  useEffect(
    function syncMapLayers() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      return applyBasemap(map, basemap, customBasemaps);
    },
    [mapRef, basemap, customBasemaps],
  );
}

/**
 * Show `basemap`. Visibility needs only the style's layers (registry
 * basemaps are in the startup style), not loaded tiles: waiting on
 * `isStyleLoaded()` (which counts tiles) left picks stuck behind a slow tile
 * server such as OpenTopoMap (bug, 2026-12-03). Before the style is parsed,
 * wait for the map as usual. Returns a cleanup for `useEffect`.
 */
export function applyBasemap(
  map: MlMap,
  basemap: BasemapId,
  customBasemaps: ReadonlyArray<CustomBasemap>,
): () => void {
  const apply = () => {
    syncCustomBasemaps(map, customBasemaps, basemap);
    syncBasemaps(map, basemap);
  };
  const styleParsed = STYLE_BASEMAPS.some((b) => map.getLayer(b.layer.id));
  if (styleParsed) {
    apply();
    return () => {
      /* empty */
    };
  }
  return runWhenMapReady(map, apply);
}

function syncBasemaps(map: MlMap, activeBasemap: BasemapId) {
  for (const b of STYLE_BASEMAPS) {
    if (!map.getLayer(b.layer.id)) {
      continue;
    }
    map.setLayoutProperty(
      b.layer.id,
      "visibility",
      b.id === activeBasemap ? "visible" : "none",
    );
  }
}

/**
 * Reconcile user-added XYZ basemaps with the live style. Built-in basemaps
 * sit in the style spec from startup; custom ones are unknown until the
 * user enters one, so we add/remove sources and layers on the fly.
 *
 * Layers are inserted *before* the first registry basemap so they share
 * the basemap z-order — the model's footprint and markers still draw on top.
 */
function syncCustomBasemaps(
  map: MlMap,
  basemaps: ReadonlyArray<CustomBasemap>,
  activeBasemap: BasemapId,
) {
  const wantedIds = new Set(basemaps.map((b) => b.id));

  // Remove any custom basemap layer/source that's no longer in the list.
  for (const layer of map.getStyle().layers) {
    if (!layer.id.startsWith(CUSTOM_BASEMAP_PREFIX)) {
      continue;
    }
    const id = layer.id.slice(CUSTOM_BASEMAP_PREFIX.length);
    if (!wantedIds.has(id)) {
      map.removeLayer(layer.id);
      if (map.getSource(layer.id)) {
        map.removeSource(layer.id);
      }
    }
  }

  // Insert before the first known basemap layer so registry basemaps and
  // user basemaps share the same band of the layer stack.
  const insertBefore = STYLE_BASEMAPS.find((b) => map.getLayer(b.layer.id))?.layer.id;

  for (const b of basemaps) {
    const layerId = customBasemapLayerId(b.id);
    if (!map.getSource(layerId)) {
      map.addSource(layerId, {
        type: "raster",
        tiles: [b.url],
        tileSize: 256,
      });
    }
    if (!map.getLayer(layerId)) {
      map.addLayer(
        {
          id: layerId,
          type: "raster",
          source: layerId,
          layout: { visibility: "none" },
        },
        insertBefore,
      );
    }
    map.setLayoutProperty(
      layerId,
      "visibility",
      b.id === activeBasemap ? "visible" : "none",
    );
  }
}
