// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { IControl, Map as MlMap } from "maplibre-gl";

/**
 * Generic MapLibre IControl that hands back a stable DOM element so a
 * React subtree can render into it via `createPortal`. The class is
 * deliberately dumb — no state, no event handling of its own. All
 * behaviour lives in the React tree; this exists purely because
 * MapLibre's IControl contract demands an HTMLElement.
 *
 * MapLibre's pointer interactions (pan, zoom, double-click-to-zoom,
 * scroll-wheel) fire on the map canvas. When the portal hosts an
 * interactive widget we don't want those gestures to leak through, so
 * the element stops them.
 */
function swallow(event: Event) {
  event.stopPropagation();
}

export class PortalControl implements IControl {
  readonly element: HTMLDivElement;

  constructor() {
    const element = document.createElement("div");
    element.className = "maplibregl-ctrl";
    element.addEventListener("mousedown", swallow);
    element.addEventListener("pointerdown", swallow);
    element.addEventListener("dblclick", swallow);
    element.addEventListener("wheel", swallow);
    this.element = element;
  }

  onAdd(_map: MlMap): HTMLElement {
    return this.element;
  }

  onRemove(): void {
    this.element.remove();
  }
}
