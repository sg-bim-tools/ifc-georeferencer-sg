import maplibregl, { type Map as MlMap } from "maplibre-gl";
import { Protocol } from "pmtiles";
import { type RefObject, useEffect, useState } from "react";
import type { ResolvedTheme } from "../../../lib/theme";
import {
  type BuildingsSource,
  buildingsSourceAfterError,
  setContextBuildingsTheme,
  syncContextBuildings,
} from "../layers/context-buildings";
import { runWhenMapReady } from "./run-when-map-ready";

// `pmtiles://` URLs (Overture buildings) are read by the PMTiles protocol.
// Registered once, when this module first loads.
maplibregl.addProtocol("pmtiles", new Protocol().tile);

/**
 * Keeps the "Buildings" layer in step with view, toggle, outline and theme. Starts
 * on Overture; an Overture load error switches to OpenFreeMap for the rest of
 * the session.
 */
export function useContextBuildings(
  mapRef: RefObject<MlMap | null>,
  {
    view,
    enabled,
    footprint,
    theme,
  }: {
    view: "2d" | "3d";
    enabled: boolean;
    footprint: ReadonlyArray<[number, number]> | null;
    theme: ResolvedTheme;
  },
): void {
  const [source, setSource] = useState<BuildingsSource>("overture");

  useEffect(
    function fallBackOnOvertureError() {
      const map = mapRef.current;
      if (!map || source !== "overture") {
        return;
      }
      const onError = (event: { sourceId?: unknown; error?: unknown }) => {
        // With a listener attached MapLibre stops logging errors itself, so
        // log every error here as it would.
        console.error(event.error);
        if (buildingsSourceAfterError("overture", event) === "openfreemap") {
          setSource("openfreemap");
        }
      };
      map.on("error", onError);
      return () => {
        map.off("error", onError);
      };
    },
    [mapRef, source],
  );

  useEffect(
    function syncBuildings() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      return runWhenMapReady(map, () => {
        syncContextBuildings(map, { view, enabled, footprint, source, theme });
        setContextBuildingsTheme(map, theme);
      });
    },
    [mapRef, view, enabled, footprint, source, theme],
  );
}
