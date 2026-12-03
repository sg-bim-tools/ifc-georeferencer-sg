/**
 * Singapore-only map box, [west, south, east, north] in WGS84 degrees.
 *
 * Derived from the SVY21 Singapore range the CORENET X check uses
 * (corenetx-check.ts: E 0–56 000 m, N 15 000–60 000 m). Its corners,
 * converted EPSG:3414 → WGS84 with the app's lookupCrs + transform, span
 * lon 103.5817–104.0849, lat 1.1519–1.5589. Rounded outward by ~4.5–5.7 km
 * so edge sites and the attribution stay usable. Checked by a unit test.
 */
export const SG_MAP_BOUNDS = [103.53, 1.1, 104.13, 1.6] as const;

/**
 * Lowest zoom the map allows. MapLibre also zooms in on its own until the
 * view fits inside `SG_MAP_BOUNDS`, so this is only a floor.
 */
export const SG_MIN_ZOOM = 9;
