/**
 * Map credits. 2D: MapLibre's attribution, always expanded. 3D (terrain,
 * trees, buildings and lots each add a credit): folded behind the ⓘ button,
 * with the shown basemap's own credit pinned beside it, because OneMap's
 * terms require its logo + attribution to stay visible
 * (onemap.gov.sg/docs/maps). User, 2026-12-03.
 */

import maplibregl, { type IControl, type Map as MlMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";
import type { ViewMode } from "../controls/view-toggle";
import { STYLE_BASEMAPS, type BasemapId } from "../layers/registry";

export interface Credits {
  compact: boolean;
  /** Credit HTML kept visible next to ⓘ (our own registry string). */
  pinned: string | null;
}

export function creditsFor(view: ViewMode, basemapId: BasemapId): Credits {
  if (view !== "3d") {
    return { compact: false, pinned: null };
  }
  const source = STYLE_BASEMAPS.find((b) => b.id === basemapId)?.source;
  const attribution = source && "attribution" in source ? source.attribution : undefined;
  return { compact: true, pinned: attribution ?? null };
}

/** The pinned basemap credit, styled like MapLibre's own credits line. */
function pinnedCredit(html: string): IControl {
  const container = document.createElement("div");
  container.className = "maplibregl-ctrl maplibregl-ctrl-attrib credits-pinned";
  const inner = document.createElement("div");
  inner.className = "maplibregl-ctrl-attrib-inner";
  inner.innerHTML = html;
  container.append(inner);
  return {
    onAdd: () => container,
    onRemove: () => {
      container.remove();
    },
  };
}

type CreditsMap = Pick<MlMap, "addControl" | "removeControl" | "hasControl" | "getContainer">;

/** Adds the credit controls; returns their removal. */
export function mountCredits(map: CreditsMap, { compact, pinned }: Credits): () => void {
  // Bottom-right controls stack from the corner in reverse order: the
  // last one added sits in the corner, so ⓘ goes last.
  const controls: Array<IControl> = [];
  if (pinned !== null) {
    controls.push(pinnedCredit(pinned));
  }
  controls.push(new maplibregl.AttributionControl({ compact }));
  for (const control of controls) {
    map.addControl(control, "bottom-right");
  }
  if (compact) {
    // MapLibre opens a compact control at first; start folded.
    const details = map
      .getContainer()
      .querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
    details?.classList.remove("maplibregl-compact-show");
    details?.removeAttribute("open");
  }
  return () => {
    for (const control of controls) {
      // map.remove() (unmount) already took them off; removing twice throws.
      if (map.hasControl(control)) {
        map.removeControl(control);
      }
    }
  };
}

export function useMapCredits(
  mapRef: RefObject<MlMap | null>,
  { compact, pinned }: Credits,
): void {
  useEffect(
    function syncCredits() {
      const map = mapRef.current;
      return map ? mountCredits(map, { compact, pinned }) : undefined;
    },
    [mapRef, compact, pinned],
  );
}
