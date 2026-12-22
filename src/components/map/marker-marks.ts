/**
 * The on-map markers (X / Y / Grid North, IfcMapConversion, IfcSite, survey
 * numbers, search pin) are HTML on top of the map canvas, so the saved map
 * image has to draw them itself. `readMarks` takes them as they stand on
 * screen; `drawMarks` paints them the same way at the image's size.
 */
import type { Map as MlMap } from "maplibre-gl";

interface Mark {
  /** CSS pixels from the map's top left. */
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  /** SVG source of a glyph or pin, else a text label. */
  svg: string | null;
  label: {
    text: string;
    font: string;
    colour: string;
    /** Null: no box, a white halo instead. */
    box: { background: string; border: string; radius: number } | null;
  } | null;
}

/** Every marker on screen, read in the same task as the captured frame. */
export function readMarks(map: MlMap): Array<Mark> {
  const origin = map.getCanvas().getBoundingClientRect();
  const marks: Array<Mark> = [];
  for (const marker of map
    .getContainer()
    .querySelectorAll<HTMLElement>(".maplibregl-marker")) {
    const opacity = Number(getComputedStyle(marker).opacity);
    const parts = marker.querySelectorAll<HTMLElement | SVGSVGElement>(
      ":scope > svg, :scope > span",
    );
    for (const part of parts.length > 0 ? parts : [marker]) {
      const box = part.getBoundingClientRect();
      const isSvg = part instanceof SVGSVGElement;
      marks.push({
        x: box.left - origin.left,
        y: box.top - origin.top,
        width: box.width,
        height: box.height,
        opacity,
        svg: isSvg ? new XMLSerializer().serializeToString(part) : null,
        label: isSvg ? null : readLabel(part),
      });
    }
  }
  return marks;
}

function readLabel(element: Element): NonNullable<Mark["label"]> {
  const style = getComputedStyle(element);
  return {
    text: element.textContent,
    font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
    colour: style.color,
    box:
      style.borderTopWidth === "0px"
        ? null
        : {
            background: style.backgroundColor,
            border: style.borderTopColor,
            radius: Number.parseFloat(style.borderTopLeftRadius),
          },
  };
}

/** Paints the marks onto the map part of the image (`ratio` px per CSS px). */
export async function drawMarks(
  context: CanvasRenderingContext2D,
  marks: ReadonlyArray<Mark>,
  ratio: number,
  mapSize: { width: number; height: number },
): Promise<void> {
  const glyphs = await Promise.all(
    marks.map(async ({ svg }) => {
      if (svg === null) {
        return null;
      }
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await image.decode();
      return image;
    }),
  );
  context.save();
  // Markers just off the map must not land on the footer.
  context.beginPath();
  context.rect(0, 0, mapSize.width, mapSize.height);
  context.clip();
  context.scale(ratio, ratio);
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const [
    index,
    { x, y, width, height, opacity, label },
  ] of marks.entries()) {
    context.globalAlpha = opacity;
    const glyph = glyphs[index];
    if (glyph) {
      context.drawImage(glyph, x, y, width, height);
    }
    if (!label) {
      continue;
    }
    context.font = label.font;
    if (label.box) {
      context.beginPath();
      context.roundRect(
        x + 0.5,
        y + 0.5,
        width - 1,
        height - 1,
        Math.min(label.box.radius, height / 2),
      );
      context.fillStyle = label.box.background;
      // The labels' `0 1px 2px` shadow; canvas shadows ignore the scale.
      context.shadowColor = "rgba(0,0,0,0.15)";
      context.shadowBlur = 2 * ratio;
      context.shadowOffsetY = ratio;
      context.fill();
      context.shadowColor = "transparent";
      context.strokeStyle = label.box.border;
      context.lineWidth = 1;
      context.stroke();
    } else {
      context.strokeStyle = "#fff";
      context.lineWidth = 3;
      context.lineJoin = "round";
      context.strokeText(label.text, x + width / 2, y + height / 2);
    }
    context.fillStyle = label.colour;
    context.fillText(label.text, x + width / 2, y + height / 2);
  }
  context.restore();
}
