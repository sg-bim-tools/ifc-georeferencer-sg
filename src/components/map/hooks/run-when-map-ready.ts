// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { Map as MlMap } from "maplibre-gl";
import { STYLE_BASEMAPS } from "../layers/registry";

/**
 * Run `apply` as soon as the map is ready for `addSource` / `addLayer` calls.
 *
 * MapLibre's lifecycle events have foot-guns when used naively from React
 * effects:
 *
 * - `map.once("load", ...)` only fires for the *first* load event. Re-
 *   registering after load has fired sits there forever — common when
 *   effects start running after async data (CRS picks, file metadata)
 *   arrives post-load.
 * - `map.isStyleLoaded()` also counts tiles, so one slow tile server froze
 *   every layer switch. A parsed style (its basemap layers exist) is enough.
 *
 * Before that, `idle` is the safe choice. It fires whenever the map fully settles
 * (style + tiles + animations done), and keeps firing on every subsequent
 * settle, so registering for it always wakes up shortly even if load
 * already fired.
 *
 * Returns a cleanup suitable for direct return from `useEffect`.
 */
export function runWhenMapReady(map: MlMap, apply: () => void): () => void {
  // `getLayer` throws while there is no style: MapLibre drops it when the
  // graphics context is lost, until the browser restores the context.
  const style: unknown = map.style;
  if (style && STYLE_BASEMAPS.some((b) => map.getLayer(b.layer.id))) {
    apply();
    return () => {
      /* empty */
    };
  }
  let cancelled = false;
  const onIdle = () => {
    if (cancelled) {
      return;
    }
    map.off("idle", onIdle);
    apply();
  };
  map.on("idle", onIdle);
  return () => {
    cancelled = true;
    map.off("idle", onIdle);
  };
}
