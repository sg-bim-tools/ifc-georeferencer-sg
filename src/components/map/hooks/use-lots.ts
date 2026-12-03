import type { Map as MlMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef } from "react";
import type { ResolvedTheme } from "../../../lib/theme";
import { createLotsLayerSync } from "../layers/lots";
import { runWhenMapReady } from "./run-when-map-ready";

/** Keeps the "Lots" layer in step with the switch, theme and map moves
 *  (2D and 3D alike). */
export function useLots(
  mapRef: RefObject<MlMap | null>,
  { enabled, theme }: { enabled: boolean; theme: ResolvedTheme },
): void {
  const syncRef = useRef<ReturnType<typeof createLotsLayerSync> | null>(null);

  useEffect(
    function createSync() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      const sync = createLotsLayerSync(map);
      syncRef.current = sync;
      return () => {
        sync.dispose();
        syncRef.current = null;
      };
    },
    [mapRef],
  );

  useEffect(
    function syncLots() {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      return runWhenMapReady(map, () => {
        syncRef.current?.update({ enabled, theme });
      });
    },
    [mapRef, enabled, theme],
  );
}
