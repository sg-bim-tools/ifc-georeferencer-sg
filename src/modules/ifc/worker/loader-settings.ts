import type { LoaderSettings } from "web-ifc";

/**
 * web-ifc settings for every model the app opens (the unit tests load
 * models with the same settings, so they match the app).
 *
 * CIRCLE_SEGMENTS 48 → web-ifc cuts every arc into 64 pieces (default 12 →
 * 16), so a 200 m-radius road-frontage arc stays within 0.02 m of the true
 * curve and doesn't fake a site/lot gap. Costs ~15 % 3D-load time and ~35 %
 * more triangles; measured in a spike.
 */
export const LOADER_SETTINGS: LoaderSettings = { CIRCLE_SEGMENTS: 48 };
