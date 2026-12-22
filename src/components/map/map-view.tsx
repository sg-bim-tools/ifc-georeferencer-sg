// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import "maplibre-gl/dist/maplibre-gl.css";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type Ref,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";

import { type CrsDef } from "#modules/crs";
import type { HelmertParams, PointPair } from "#modules/helmert/solve";
import type { MapOverlaySignals } from "#state/georef-status/types";
import { useStickyState } from "../../lib/use-sticky-state";
import { useResolvedTheme } from "../../lib/use-theme";
import { LayersPanel } from "./controls/layers-panel";
import { SearchBox } from "./controls/search-box";
import { ViewToggle, type ViewMode } from "./controls/view-toggle";
import { ZoomToModel } from "./controls/zoom-to-model";
import { SaveMapImage } from "./controls/save-map-image";
import { mapImageFileName, renderMapImage } from "./map-image";
import { emitLog } from "../../lib/log";
import { triggerDownload } from "../../lib/download";
import { useAnchorPicker, type PickedAnchor } from "./hooks/use-anchor-picker";
import {
  computeAxesGeometry,
  PLACEMENT_DEFAULT_ON,
  PLACEMENT_STORAGE_KEY,
  useAxesLayer,
} from "./hooks/use-axes-layer";
import { useCrsAutoZoom } from "./hooks/use-crs-auto-zoom";
import { useMapInit } from "./hooks/use-map-init";
import { useMapLayers } from "./hooks/use-map-layers";
import { frameCamera, useMapOverlays } from "./hooks/use-map-overlays";
import { useContextBuildings } from "./hooks/use-context-buildings";
import { useTrees } from "./hooks/use-trees";
import { useLots } from "./hooks/use-lots";
import { creditsFor, useMapCredits } from "./hooks/use-map-credits";
import { TREES_DEFAULT_ON, TREES_STORAGE_KEY } from "./layers/trees";
import { LOTS_DEFAULT_ON, LOTS_STORAGE_KEY } from "./layers/lots";
import {
  BUILDINGS_DEFAULT_ON,
  BUILDINGS_STORAGE_KEY,
} from "./layers/context-buildings";
import { useResidualsLayer } from "./hooks/use-residuals-layer";
import { useThreeDLayer } from "./hooks/use-three-d-layer";
import {
  CUSTOM_BASEMAPS_STORAGE_KEY,
  CustomBasemapsSchema,
  type CustomBasemap,
} from "./layers/custom-basemap";
import {
  DEFAULT_BASEMAP_ID,
  effectiveBasemap,
  type BasemapId,
} from "./layers/registry";

const mapContainerStyle = { gridArea: "map" };

function deriveThreeDDisabled(
  parameters: HelmertParams | null,
  activeCrs: CrsDef | null,
): string | null {
  if (parameters === null) {
    return "Set a target CRS and solve / pick an anchor to enable 3D.";
  }
  if (activeCrs === null) {
    return "Waiting for target CRS to resolve…";
  }
  return null;
}

/**
 * Imperative API exposed via `ref`. Workspace calls these from event
 * handlers (solve, pick, reset, reproject, sidecar apply) — keeping
 * camera framing event-shaped instead of an effect that watches state
 * and recovers "did the user just do something" via provenance bails.
 *
 * `frameToContent` is a no-op when 3D is the active view; 3D owns its
 * camera and only flies on the initial 3D placement, so 2D's framing
 * shouldn't fight it.
 */
export interface MapViewHandle {
  frameToContent: (signals: MapOverlaySignals) => void;
  /**
   * Fly the camera to an explicit WGS84 point (the IfcSite RefLat/RefLon),
   * ignoring footprint / MapConversion. Backs the source card's "Zoom to
   * IfcSite" button, whose job is to locate a site reference that sits far
   * from the rest of the model, where the regular "zoom to model" framing
   * would never land. Unlike `frameToContent`, this runs in 3D too: 3D
   * renders on the same MapLibre camera, so `flyTo` recenters while keeping
   * the current pitch/bearing.
   */
  flyToSite: (site: { lat: number; lon: number }) => void;
}

function useCustomBasemaps(setBasemap: Dispatch<SetStateAction<BasemapId>>) {
  const [customBasemaps, setCustomBasemaps] = useStickyState<
    Array<CustomBasemap>
  >(CUSTOM_BASEMAPS_STORAGE_KEY, [], { schema: CustomBasemapsSchema });

  function handleAddCustomBasemap(b: CustomBasemap) {
    setCustomBasemaps((previous) => [...previous, b]);
    setBasemap(b.id);
  }

  function handleRemoveCustomBasemap(id: string) {
    setCustomBasemaps((previous) => previous.filter((b) => b.id !== id));
    setBasemap((current) => (current === id ? DEFAULT_BASEMAP_ID : current));
  }

  return { customBasemaps, handleAddCustomBasemap, handleRemoveCustomBasemap };
}

export interface MapViewProps {
  /** Helmert params — used to anchor the 3D model on the globe. */
  parameters: HelmertParams | null;
  /**
   * Resolved target CRS. Null while Workspace is still fetching the CRS
   * definition — children skip transforms until it's ready. Because this
   * is a CrsDef (not a raw code string), holding it implies proj4js has
   * the definition registered.
   */
  activeCrs: CrsDef | null;
  /**
   * 2D map overlay signals — markers, footprint hull, and the camera
   * framing target. Derived in Workspace so the imperative
   * `frameToContent` API can also be called with synchronously-computed
   * "next" signals from new params (without waiting for React to
   * commit the dispatch that would re-derive them).
   */
  overlaySignals: MapOverlaySignals;
  /** True while the sidebar is awaiting a map click to set the anchor. */
  isPickingAnchor: boolean;
  /** Fires once per click while `isPickingAnchor` is true. */
  onAnchorPicked: (point: PickedAnchor) => void;
  /** Fires when the user presses Escape while picking. */
  onCancelPickAnchor: () => void;
  /** Point pairs from the most recent least-squares fit; drives the
   *  fitted-dot overlay. Null when no fit has run. */
  residualsPoints: Array<PointPair> | null;
  /**
   * True when the loaded file contains IfcSpace entities. Drives whether
   * the "IFC content" section appears in the Layers panel.
   */
  hasSpaces: boolean;
  /**
   * CORENET X form only: the IfcSite origin and rotation (the transform is
   * zero there). The axes are drawn from it, and the 3D model takes its
   * height from the model frame instead of sampling terrain.
   */
  siteFormParameters?: HelmertParams | null;
  /** Bumped when the open model was rewritten (re-extract 3D meshes). */
  modelEpoch?: number;
  /** Open IFC file name; names the saved map image. */
  fileName?: string | null;
  /** Imperative handle for parent-driven framing. */
  ref?: Ref<MapViewHandle>;
}

/**
 * Thin composition of map hooks: `useMapInit` owns the map instance + the
 * 2D/3D and Layers controls; the other hooks react to prop / UI-state
 * changes. All map-specific state (reference marker, footprint hull,
 * basemap) lives here so that parent re-renders triggered by
 * Helmert param edits don't require re-threading map data through props.
 */
export function MapView({
  parameters,
  activeCrs,
  overlaySignals,
  isPickingAnchor,
  onAnchorPicked,
  onCancelPickAnchor,
  residualsPoints,
  hasSpaces,
  siteFormParameters = null,
  modelEpoch = 0,
  fileName = null,
  ref,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<ViewMode>("2d");
  const [basemap, setBasemap] = useState<BasemapId>(DEFAULT_BASEMAP_ID);
  const [showPlacement, setShowPlacement] = useStickyState<boolean>(
    PLACEMENT_STORAGE_KEY,
    PLACEMENT_DEFAULT_ON,
  );
  const [showSpaces, setShowSpaces] = useStickyState<boolean>(
    "ifcgref:show-spaces:v1",
    true,
  );
  // Storage key keeps its legacy name so existing user preferences survive
  // the rename. The feature is exposed as "X-ray" in the UI.
  const [xray, setXray] = useStickyState<boolean>(
    "ifcgref:transparent-basemap:v1",
    false,
  );
  // Storage key keeps its "osm" name so saved choices survive the switch to
  // Overture. Exposed as "Buildings" in the UI.
  const [buildings, setBuildings] = useStickyState<boolean>(
    BUILDINGS_STORAGE_KEY,
    BUILDINGS_DEFAULT_ON,
  );
  const [trees, setTrees] = useStickyState<boolean>(
    TREES_STORAGE_KEY,
    TREES_DEFAULT_ON,
  );
  const [lots, setLots] = useStickyState<boolean>(
    LOTS_STORAGE_KEY,
    LOTS_DEFAULT_ON,
  );

  const { mapRef, portals } = useMapInit(containerRef);

  const { customBasemaps, handleAddCustomBasemap, handleRemoveCustomBasemap } =
    useCustomBasemaps(setBasemap);

  // Gate the 3D toggle: without solved Helmert params + a resolved CRS the
  // 3D layer would render a blank view, so surface the reason in the button
  // tooltip and ignore clicks. If the user is already on 3D when one of
  // these is lost, fall back to an *effective* 2D without mutating stored
  // view — so that if params come back they re-enter 3D automatically.
  const threeDDisabledReason = deriveThreeDDisabled(parameters, activeCrs);
  const effectiveView: ViewMode = threeDDisabledReason === null ? view : "2d";

  // "Anchor" = anything the overlay hook can frame to. We use the *filtered*
  // siteReference (null when outside the active CRS bbox) so an out-of-bbox
  // IfcSite doesn't suppress the CRS-area auto-zoom — there'd be nothing on
  // the map to look at otherwise.
  const hasAnchor = parameters != null || overlaySignals.siteReference != null;
  const axesGeometry = useMemo(
    () =>
      computeAxesGeometry(
        parameters && (siteFormParameters ?? parameters),
        activeCrs,
      ),
    [parameters, siteFormParameters, activeCrs],
  );
  useCrsAutoZoom(mapRef, activeCrs, hasAnchor);
  useMapOverlays(mapRef, overlaySignals, { showSpaces, showPlacement });

  // Imperative camera framing — driven by Workspace event handlers
  // (solve, pick, reset, reproject, sidecar apply) plus its own
  // first-appearance and footprint-promotion effects. 3D bails because
  // it owns its own camera while active.
  useImperativeHandle(
    ref,
    () => ({
      frameToContent(signals) {
        if (effectiveView !== "2d") {
          return;
        }

        const map = mapRef.current;

        if (!map) {
          return;
        }

        // Still levelling after 3D: finish that too.
        frameCamera(map, signals, { duration: 100, flat: map.isEasing() });
      },
      flyToSite(site) {
        const map = mapRef.current;

        if (!map) {
          return;
        }

        map.flyTo({ center: [site.lon, site.lat], zoom: 17, duration: 600 });
      },
    }),
    [effectiveView, mapRef],
  );

  useAxesLayer(mapRef, showPlacement ? axesGeometry : null);
  useResidualsLayer(mapRef, residualsPoints, parameters, activeCrs);
  const { isLoading: isLoadingThreeD } = useThreeDLayer(mapRef, {
    view: effectiveView,
    parameters,
    activeCrs,
    showSpaces,
    xray,
    heightInModel: siteFormParameters !== null,
    modelEpoch,
  });
  // The switch back to 2D frames the model. After `useThreeDLayer`: its own
  // effect levels the camera first, which would cancel an earlier framing.
  const frameOnFlatRef = useRef(false);
  const frameFlat = useEffectEvent(() => {
    if (mapRef.current) {
      frameCamera(mapRef.current, overlaySignals, {
        duration: 600,
        flat: true,
      });
    }
  });
  useEffect(() => {
    if (effectiveView === "2d" && frameOnFlatRef.current) {
      frameOnFlatRef.current = false;
      frameFlat();
    }
  }, [effectiveView]);
  // Dark theme swaps OneMap Default for OneMap Night (the picker keeps
  // showing the user's own choice) and darkens the building blocks.
  const theme = useResolvedTheme();
  useContextBuildings(mapRef, {
    view: effectiveView,
    enabled: buildings,
    footprint: overlaySignals.footprint,
    theme,
  });
  useTrees(mapRef, {
    view: effectiveView,
    enabled: trees,
    footprint: overlaySignals.footprint,
    theme,
  });
  useLots(mapRef, { enabled: lots, theme });
  const shownBasemap = effectiveBasemap(basemap, theme);
  useMapLayers(mapRef, { basemap: shownBasemap, customBasemaps });
  useMapCredits(mapRef, creditsFor(effectiveView, shownBasemap));
  useAnchorPicker(mapRef, isPickingAnchor, onAnchorPicked, onCancelPickAnchor);

  return (
    <section style={mapContainerStyle}>
      <div ref={containerRef} className="h-full w-full overflow-hidden" />
      {portals && (
        <>
          {createPortal(
            <ViewToggle
              view={effectiveView}
              disabledReason={threeDDisabledReason}
              isLoading={isLoadingThreeD}
              onChange={(next) => {
                setView(next);
                // 3D's initial placement flyTo may have moved the camera
                // while 2D was hidden; reframe to current overlays on return.
                frameOnFlatRef.current = next === "2d";
              }}
            />,
            portals.viewToggle,
          )}

          {createPortal(
            <LayersPanel
              basemap={basemap}
              customBasemaps={customBasemaps}
              hasSpaces={hasSpaces}
              showSpaces={showSpaces}
              hasPlacement={axesGeometry !== null || overlaySignals.mapConversion != null}
              showPlacement={showPlacement}
              onShowPlacementChange={setShowPlacement}
              xray={xray}
              buildings={buildings}
              trees={trees}
              lots={lots}
              isThreeD={effectiveView === "3d"}
              onShowSpacesChange={setShowSpaces}
              onXrayChange={setXray}
              onBuildingsChange={setBuildings}
              onTreesChange={setTrees}
              onLotsChange={setLots}
              onBasemapChange={setBasemap}
              onAddCustomBasemap={handleAddCustomBasemap}
              onRemoveCustomBasemap={handleRemoveCustomBasemap}
            />,
            portals.layers,
          )}

          {createPortal(<SearchBox mapRef={mapRef} />, portals.search)}

          {createPortal(
            <ZoomToModel
              isDisabled={
                overlaySignals.footprint === null &&
                overlaySignals.mapConversion === null &&
                overlaySignals.siteReference === null
              }
              onPress={() => {
                const map = mapRef.current;
                if (!map) {
                  return;
                }
                frameCamera(map, overlaySignals, {
                  duration: 600,
                  // Still levelling after 3D: finish that too.
                  flat: effectiveView === "2d" && map.isEasing(),
                });
              }}
            />,
            portals.zoomToModel,
          )}

          {createPortal(
            <SaveMapImage
              onSave={async () => {
                const map = mapRef.current;
                if (!map) {
                  return;
                }
                const date = new Date();
                try {
                  const blob = await renderMapImage(map, { theme, date });
                  triggerDownload(blob, mapImageFileName(fileName, date));
                } catch (error) {
                  console.error(error);
                  emitLog({
                    level: "error",
                    message: `Couldn't save the map image: ${error instanceof Error ? error.message : String(error)}`,
                  });
                }
              }}
            />,
            portals.saveImage,
          )}
        </>
      )}
    </section>
  );
}
