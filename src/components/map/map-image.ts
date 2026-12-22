/**
 * "Save map image" (camera button, user 2026-12-03): a PNG of what the map
 * shows, at 3× its on-screen size, with a footer burned in below it: scale
 * bar, north arrow, date and the full credits of every source on screen
 * (OneMap logo + credit, the SLA/URA open-data notice while Lots show).
 *
 * How the pixels are read: the map keeps no copy of its last frame
 * (preserveDrawingBuffer off, the cheaper default). So the capture raises
 * the pixel ratio, waits until the map is idle, forces a redraw and copies
 * the canvas in the same task, before the browser clears it. The 3D model
 * (a custom layer) draws into the same frame. Then the ratio goes back. The
 * markers are HTML on top of the canvas: `marker-marks.ts` draws those.
 */

import type { Map as MlMap } from "maplibre-gl";
import type { ResolvedTheme } from "../../lib/theme";
import { drawMarks, readMarks } from "./marker-marks";

/** Wanted size of the image: 3× the map's CSS size. */
const IMAGE_RATIO = 3;
/** Longest scale bar, in CSS pixels. */
const SCALE_BAR_MAX_PX = 120;
/** Equator length (m) / 512 px world at zoom 0, as MapLibre tiles it. */
const METRES_PER_PIXEL_Z0 = 40_075_016.686 / 512;

// ---------------------------------------------------------------- pure

/** 3×, else the largest whole-or-half ratio whose canvas the GPU can hold
 *  (`maxSize` per side); never below 1×. */
export function pickPixelRatio(
  cssWidth: number,
  cssHeight: number,
  maxSize: number,
  want = IMAGE_RATIO,
): number {
  for (let ratio = want; ratio > 1; ratio -= 0.5) {
    if (
      Math.floor(cssWidth * ratio) <= maxSize &&
      Math.floor(cssHeight * ratio) <= maxSize
    ) {
      return ratio;
    }
  }
  return 1;
}

/** Ground metres per CSS pixel at a latitude and zoom (web mercator). */
export function metresPerPixel(lat: number, zoom: number): number {
  return (METRES_PER_PIXEL_Z0 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/** The longest round length (1, 2 or 5 × 10ⁿ m) that fits in `maxPx`. */
export function scaleBar(
  metresPerPx: number,
  maxPx = SCALE_BAR_MAX_PX,
): { metres: number; label: string; widthPx: number } {
  const most = metresPerPx * maxPx;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = Number(
    (
      [5, 2, 1].map((step) => step * power).find((m) => m <= most) ?? power
    ).toPrecision(12),
  );
  const label =
    metres >= 1000 ? `${String(metres / 1000)} km` : `${String(metres)} m`;
  return { metres, label, widthPx: metres / metresPerPx };
}

/** The date in Singapore, YYYY-MM-DD. */
function isoDate(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}

/** `{ifc name}-map-{YYYY-MM-DD}.png`, or `map-{YYYY-MM-DD}.png`. */
export function mapImageFileName(
  ifcFileName: string | null,
  date: Date,
): string {
  const stem = ifcFileName?.replace(/\.ifc$/i, "");
  return `${stem ? `${stem}-` : ""}map-${isoDate(date)}.png`;
}

// ---------------------------------------------------------------- credits

/** What the footer needs from the style, in plain data. */
export interface CreditsInput {
  zoom: number;
  layers: Array<{
    source?: string;
    minzoom?: number;
    maxzoom?: number;
    visibility?: unknown;
  }>;
  /** Attribution HTML by source id. */
  attributions: Record<string, string | undefined>;
  terrainSource: string | null;
}

export interface FooterCredit {
  text: string;
  /** Image URL from the credit's own <img> (the OneMap logo). */
  logo: string | null;
}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  copy: "©",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
};

function htmlToText(html: string): string {
  return html
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll(/&(#\d+|[a-z]+);/gi, (entity: string, name: string) =>
      name.startsWith("#")
        ? String.fromCodePoint(Number(name.slice(1)))
        : (ENTITIES[name] ?? entity),
    )
    .replaceAll(/\s+/g, " ")
    .trim();
}

/**
 * Credits of the sources on screen, as MapLibre's credits pick them: a
 * source counts when one of its layers shows at this zoom (or it drives the
 * terrain); each once, none that another one already contains.
 */
export function footerCredits({
  zoom,
  layers,
  attributions,
  terrainSource,
}: CreditsInput): Array<FooterCredit> {
  const shown = layers
    .filter(
      (layer) =>
        layer.source !== undefined &&
        layer.visibility !== "none" &&
        !(layer.minzoom && zoom < layer.minzoom) &&
        !(layer.maxzoom && zoom >= layer.maxzoom),
    )
    .map((layer) => layer.source);
  const html: Array<string> = [];
  for (const id of terrainSource === null ? shown : [...shown, terrainSource]) {
    const attribution = id === undefined ? undefined : attributions[id]?.trim();
    if (attribution && !html.includes(attribution)) {
      html.push(attribution);
    }
  }
  return html
    .filter((a) => !html.some((other) => other !== a && other.includes(a)))
    .map((a) => ({
      text: htmlToText(a),
      logo: /<img[^>]*\ssrc="([^"]+)"/i.exec(a)?.[1] ?? null,
    }));
}

/** Reads `CreditsInput` from the live map (public API only). */
function creditsInput(map: MlMap): CreditsInput {
  const layers = map.getLayersOrder().map((id) => {
    const layer = map.getLayer(id);
    return {
      source: layer?.source,
      minzoom: layer?.minzoom,
      maxzoom: layer?.maxzoom,
      visibility: layer?.visibility,
    };
  });
  const terrainSource = map.getTerrain()?.source ?? null;
  const attributions: Record<string, string | undefined> = {};
  for (const id of [...layers.map((l) => l.source), terrainSource]) {
    if (id) {
      attributions[id] = map.getSource(id)?.attribution;
    }
  }
  return { zoom: map.getZoom(), layers, attributions, terrainSource };
}

// ---------------------------------------------------------------- capture

/**
 * The slice of the MapLibre map the capture touches (tests pass a fake).
 * `_overridePixelRatio` and `_maxCanvasSize` are MapLibre internals (checked
 * on 5.24.1; a unit test drives them on the real Map prototype): recheck them on
 * every MapLibre upgrade.
 */
export type CaptureMap = Pick<
  MlMap,
  | "setPixelRatio"
  | "on"
  | "once"
  | "off"
  | "redraw"
  | "triggerRepaint"
  | "getCanvas"
  | "_overridePixelRatio"
  | "_maxCanvasSize"
> & { painter?: Pick<MlMap["painter"], "terrainFacilitator"> };

/** Changing the pixel ratio empties MapLibre's terrain depth buffer without
 *  redrawing it, which hides every label in 3D until the map moves. */
function redrawTerrainDepth(map: CaptureMap): void {
  if (map.painter) {
    map.painter.terrainFacilitator.depthDirty = true;
  }
}

/**
 * Renders the map at `ratio`, hands the canvas to `read` right after a
 * redraw (same task, so the frame is still there), then puts the map's own
 * pixel ratio and canvas cap back, whether it worked or not. Ends at once if
 * the map is removed meanwhile (and then leaves it alone). Every exit clears
 * its timer and listeners.
 */
export async function captureMap<T>(
  map: CaptureMap,
  ratio: number,
  maxSize: number,
  read: (canvas: HTMLCanvasElement) => T,
  timeoutMs = 30_000,
): Promise<T> {
  // MapLibre internals (see CaptureMap): recheck on a MapLibre upgrade.
  const ownRatio = map._overridePixelRatio ?? null;
  const ownMaxCanvas = map._maxCanvasSize;
  const state = { removed: false };
  let stopWaiting: (() => void) | undefined;
  try {
    // Runs at once: the timer and listeners exist before anything can throw.
    const idle = new Promise<void>((resolve, reject) => {
      const onIdle = () => {
        resolve();
      };
      const onRemove = () => {
        state.removed = true;
        reject(new Error("the map was closed during the capture"));
      };
      const timer = setTimeout(() => {
        reject(new Error("the map did not finish loading in time"));
      }, timeoutMs);
      void map.once("idle", onIdle);
      map.on("remove", onRemove);
      stopWaiting = () => {
        clearTimeout(timer);
        map.off("idle", onIdle);
        map.off("remove", onRemove);
      };
    });
    // MapLibre caps the canvas at 4096 px a side by default; lift it to the
    // GPU's limit for this one frame.
    map._maxCanvasSize = [maxSize, maxSize];
    map.setPixelRatio(ratio);
    redrawTerrainDepth(map);
    map.triggerRepaint();
    await idle;
    map.redraw();
    return read(map.getCanvas());
  } finally {
    stopWaiting?.();
    if (!state.removed) {
      map._maxCanvasSize = ownMaxCanvas;
      // null = follow the screen's devicePixelRatio again (MapLibre's docs
      // say so; its type only says number).
      // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style
      map.setPixelRatio(ownRatio as number);
      redrawTerrainDepth(map);
    }
  }
}

/** Runs `task` unless a previous run is still going (then does nothing). */
export function exclusive<A extends Array<unknown>>(
  task: (...arguments_: A) => Promise<void>,
): (...arguments_: A) => Promise<void> {
  let running = false;
  return async (...arguments_) => {
    if (running) {
      return;
    }
    running = true;
    try {
      await task(...arguments_);
    } finally {
      running = false;
    }
  };
}

// ---------------------------------------------------------------- footer

const FOOTER_COLOURS = {
  light: { background: "#ffffff", text: "#334155", rule: "#e2e8f0" },
  dark: { background: "#0f172a", text: "#cbd5e1", rule: "#334155" },
} as const;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = "anonymous"; // CORS-enabled (OneMap sends ACAO: *)
  image.src = url;
  return image.decode().then(() => image);
}

/** Loads each credit logo once. A logo that fails or takes longer than
 *  `timeoutMs` (a stalled connection never settles) stops the save. */
export async function loadLogos<I>(
  urls: Iterable<string>,
  load: (url: string) => Promise<I>,
  timeoutMs = 10_000,
): Promise<Map<string, I>> {
  const logos = new Map<string, I>();
  for (const url of new Set(urls)) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("timed out"));
      }, timeoutMs);
    });
    try {
      logos.set(url, await Promise.race([load(url), timeout]));
    } catch {
      throw new Error(`couldn't load the credit logo ${url}`);
    } finally {
      clearTimeout(timer);
    }
  }
  return logos;
}

/** The logo at its own aspect ratio, `size` px tall. */
export function logoBox(
  image: { naturalWidth: number; naturalHeight: number },
  size: number,
): { width: number; height: number } {
  const aspect =
    image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 1;
  return { width: size * aspect, height: size };
}

/** Splits `text` into lines no wider than `width` (first line `firstWidth`). */
function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  firstWidth: number,
  width: number,
): Array<string> {
  const lines: Array<string> = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (
      line &&
      context.measureText(next).width >
        (lines.length === 0 ? firstWidth : width)
    ) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  lines.push(line);
  return lines;
}

interface FooterInput {
  map: HTMLCanvasElement;
  marks: ReturnType<typeof readMarks>;
  /** Image pixels per CSS pixel. */
  ratio: number;
  metresPerPx: number;
  bearing: number;
  date: Date;
  credits: Array<FooterCredit>;
  logos: Map<string, HTMLImageElement>;
  theme: ResolvedTheme;
}

/** The map image with the footer strip below it, as a PNG. */
async function composeImage({
  map,
  marks,
  ratio: u,
  metresPerPx,
  bearing,
  date,
  credits,
  logos,
  theme,
}: FooterInput): Promise<Blob> {
  const colours = FOOTER_COLOURS[theme];
  const width = map.width;
  const pad = 12 * u;
  const rowHeight = 24 * u;
  const creditSize = 11 * u;
  const lineHeight = 15 * u;
  const logoSize = 13 * u;
  const textWidth = width - 2 * pad;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("the browser could not make a 2D canvas");
  }
  context.font = `${String(creditSize)}px ${FONT}`;
  const blocks = credits.map((credit) => {
    const logo = credit.logo ? logos.get(credit.logo) : undefined;
    const box = logo ? logoBox(logo, logoSize) : null;
    const indent = box ? box.width + 4 * u : 0;
    return {
      logo: logo && box ? { image: logo, ...box } : null,
      indent,
      lines: wrap(context, credit.text, textWidth - indent, textWidth),
    };
  });
  const creditLines = blocks.reduce(
    (sum, block) => sum + block.lines.length,
    0,
  );
  const footerHeight = Math.ceil(
    pad + rowHeight + 6 * u + creditLines * lineHeight + pad,
  );
  canvas.width = width;
  canvas.height = map.height + footerHeight;

  context.fillStyle = colours.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(map, 0, 0);
  await drawMarks(context, marks, u, map);
  context.fillStyle = colours.rule;
  context.fillRect(0, map.height, width, Math.max(1, Math.round(u)));

  const top = map.height + pad;
  const middle = top + rowHeight / 2;
  context.fillStyle = colours.text;
  context.strokeStyle = colours.text;
  context.textBaseline = "middle";

  // Scale bar: a line with end ticks, its length beside it.
  const bar = scaleBar(metresPerPx);
  const barWidth = bar.widthPx * u;
  context.lineWidth = 2 * u;
  context.beginPath();
  context.moveTo(pad, middle - 5 * u);
  context.lineTo(pad, middle + 4 * u);
  context.lineTo(pad + barWidth, middle + 4 * u);
  context.lineTo(pad + barWidth, middle - 5 * u);
  context.stroke();
  context.font = `${String(12 * u)}px ${FONT}`;
  context.textAlign = "left";
  context.fillText(bar.label, pad + barWidth + 8 * u, middle);

  // North arrow, turned by the map bearing.
  const arrowX =
    pad + barWidth + 8 * u + context.measureText(bar.label).width + 28 * u;
  const r = 9 * u;
  context.save();
  context.translate(arrowX, middle);
  context.rotate((-bearing * Math.PI) / 180);
  context.beginPath();
  context.moveTo(0, -r);
  context.lineTo(r * 0.6, r);
  context.lineTo(0, r * 0.45);
  context.lineTo(-r * 0.6, r);
  context.closePath();
  context.fill();
  context.restore();
  context.fillText("N", arrowX + r + 4 * u, middle);

  context.textAlign = "right";
  context.fillText(isoDate(date), width - pad, middle);

  // Credits, each source on its own line(s), the logo before its credit.
  context.textAlign = "left";
  context.font = `${String(creditSize)}px ${FONT}`;
  let y = top + rowHeight + 6 * u + lineHeight / 2;
  for (const { logo, indent, lines } of blocks) {
    if (logo) {
      context.drawImage(
        logo.image,
        pad,
        y - logo.height / 2,
        logo.width,
        logo.height,
      );
    }
    for (const [index, line] of lines.entries()) {
      context.fillText(line, pad + (index === 0 ? indent : 0), y);
      y += lineHeight;
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(
          new Error("the browser could not make the PNG (image too large?)"),
        );
      }
    }, "image/png");
  });
}

/** Largest canvas side the GPU can draw (texture and renderbuffer limit). */
function gpuMaxSize(canvas: HTMLCanvasElement): number {
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!gl) {
    throw new Error("WebGL is not available");
  }
  return Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
}

/** Copies the WebGL canvas into a 2D canvas (must run in the render task). */
function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext("2d")?.drawImage(source, 0, 0);
  return copy;
}

/** Renders the PNG (map + footer) for the map as it is now. */
export async function renderMapImage(
  map: MlMap,
  { theme, date }: { theme: ResolvedTheme; date: Date },
): Promise<Blob> {
  const canvas = map.getCanvas();
  const cssWidth = canvas.clientWidth;
  const maxSize = gpuMaxSize(canvas);
  const ratio = pickPixelRatio(cssWidth, canvas.clientHeight, maxSize);
  const credits = footerCredits(creditsInput(map));
  // Logos first: a missing OneMap logo (required by its terms) stops here,
  // before the map flickers.
  const logos = await loadLogos(
    credits.flatMap((c) => (c.logo ? [c.logo] : [])),
    loadImage,
  );
  const { image, marks } = await captureMap(map, ratio, maxSize, (frame) => ({
    image: copyCanvas(frame),
    marks: readMarks(map),
  }));
  return composeImage({
    map: image,
    marks,
    ratio: image.width / cssWidth,
    metresPerPx: metresPerPixel(map.getCenter().lat, map.getZoom()),
    bearing: map.getBearing(),
    date,
    credits,
    logos,
    theme,
  });
}
