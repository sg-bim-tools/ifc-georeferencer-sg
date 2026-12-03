import type { Map as MlMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef } from "react";
import type { ResolvedTheme } from "../../../lib/theme";
import { createTreeLayerSync } from "../layers/trees";
import { runWhenMapReady } from "./run-when-map-ready";

/** Keeps the "Trees" layer in step with view, switch, outline, theme and map
 *  moves. */
export function useTrees(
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
  const syncRef = useRef<ReturnType<typeof createTreeLayerSync> | null>(null);

  useEffect(
    function createSync() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      const sync = createTreeLayerSync(map);
      syncRef.current = sync;
      return () => {
        sync.dispose();
        syncRef.current = null;
      };
    },
    [mapRef],
  );

  useEffect(
    function syncTrees() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      return runWhenMapReady(map, () => {
        syncRef.current?.update({ view, enabled, footprint, theme });
      });
    },
    [mapRef, view, enabled, footprint, theme],
  );
}
