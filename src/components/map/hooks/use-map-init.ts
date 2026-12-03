// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import maplibregl, { type Map as MlMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef, useState } from "react";
import { PortalControl } from "../controls/portal-control";
import { SG_MAP_BOUNDS, SG_MIN_ZOOM } from "../sg-bounds";
import { startupBasemapId } from "../layers/registry";
import { buildStyle } from "../style";

export interface MapPortals {
  viewToggle: HTMLDivElement;
  layers: HTMLDivElement;
  search: HTMLDivElement;
  zoomToModel: HTMLDivElement;
  saveImage: HTMLDivElement;
}

export interface MapInitResult {
  mapRef: RefObject<MlMap | null>;
  /**
   * Null until the map has mounted. Once set, each field is a stable
   * DOM node the caller renders into via `createPortal`. Cleared on
   * unmount so `createPortal` disappears from the React tree before
   * the nodes are removed.
   */
  portals: MapPortals | null;
}

/**
 * Initialize the MapLibre map and mount three `PortalControl`
 * instances — one per interactive control position. The React tree
 * renders into those portal elements so controls can be built with
 * `react-aria-components` and normal React data flow instead of
 * hand-rolled IControl classes.
 */
export function useMapInit(
  containerRef: RefObject<HTMLDivElement | null>,
): MapInitResult {
  const mapRef = useRef<MlMap | null>(null);
  const [portals, setPortals] = useState<MapPortals | null>(null);

  useEffect(
    function createMaplibreMap() {
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const map = new maplibregl.Map({
        container,
        // Start on the basemap the theme shows (index.html set the `dark`
        // class before React ran), so dark mode never flashes light tiles.
        style: buildStyle(
          startupBasemapId(
            document.documentElement.classList.contains("dark")
              ? "dark"
              : "light",
          ),
        ),
        // Singapore (OneMap docs' example centre). Zoom 10 fits the whole
        // island and is where OneMap's 256 px tiles (minzoom 11) start.
        center: [103.854_534_9, 1.286_810_8],
        zoom: 10,
        // Singapore only: panning and zooming out stop at this box.
        maxBounds: [...SG_MAP_BOUNDS],
        minZoom: SG_MIN_ZOOM,
        // Credits are added by useMapCredits (expanded in 2D, compact with
        // the OneMap credit pinned in 3D).
        attributionControl: false,
      });
      map.addControl(
        new maplibregl.NavigationControl({
          visualizePitch: true,
          visualizeRoll: true,
        }),
        "top-right",
      );
      map.addControl(
        new maplibregl.ScaleControl({ unit: "metric" }),
        "bottom-left",
      );

      const zoomToModel = new PortalControl();
      const saveImage = new PortalControl();
      const viewToggle = new PortalControl();
      const layers = new PortalControl();
      const search = new PortalControl();

      map.addControl(zoomToModel, "top-right");
      map.addControl(saveImage, "top-right");
      map.addControl(viewToggle, "top-right");
      map.addControl(search, "top-left");
      map.addControl(layers, "top-right");

      mapRef.current = map;

      if (import.meta.env.DEV) {
        (globalThis as unknown as { __map?: maplibregl.Map }).__map = map;
      }

      // eslint-disable-next-line @eslint-react/set-state-in-effect
      setPortals({
        viewToggle: viewToggle.element,
        layers: layers.element,
        search: search.element,
        zoomToModel: zoomToModel.element,
        saveImage: saveImage.element,
      });

      return () => {
        setPortals(null);
        map.remove();
        mapRef.current = null;
        if (import.meta.env.DEV) {
          delete (globalThis as unknown as { __map?: maplibregl.Map }).__map;
        }
      };
    },
    [containerRef],
  );

  return { mapRef, portals };
}
