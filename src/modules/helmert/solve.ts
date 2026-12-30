// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { ok, err, type Result } from "neverthrow";

/**
 * # Unit policy
 *
 * `HelmertParams` and every `XYZ` consumed/produced by `applyHelmert` and
 * `solveHelmertJoint`/`solveHelmertSplit` are in **metres**. The codebase
 * normalises at two boundaries:
 *
 * 1. **Worker read boundary** (`worker/ifc/metadata.ts`) — every
 *    IfcLengthMeasure-typed value (Eastings/Northings/OrthogonalHeight,
 *    IfcSite.RefElevation, ObjectPlacement.Location coords) is multiplied
 *    by `ifcMetresPerUnit` once.
 * 2. **proj4 boundary** (`modules/crs/transform.ts`) — metres ↔ CRS-native
 *    units (×`crsMetresPerUnit` / ÷). Identity for metric CRS.
 *
 * As a consequence, `xScale`, `yScale`, and `zScale` are **dimensionless**
 * real Helmert scale factors, typically 1.0.
 * `applyHelmert(local_metres, params_metres) → output_metres`.
 */

export interface XYZ {
  x: number;
  y: number;
  z: number;
}

export interface PointPair {
  /** Local IFC coordinates */
  local: XYZ;
  /** Projected CRS coordinates */
  target: XYZ;
}

export interface HelmertParams {
  /**
   * Per-axis scale factors. Three independent fields to faithfully
   * represent IFC 4.3's `IfcMapConversionScaled` (which carries `Scale`
   * plus `FactorX`, `FactorY`, `FactorZ` — effective per-axis scale is the
   * product). Pre-4.3 schemas only carry one isotropic Scale; on read all
   * three end up equal. Our fitters always produce `xScale === yScale`
   * (no horizontal anisotropy from a conformal projection); `xScale ≠
   * yScale` only enters via reading a non-conformal file authored elsewhere.
   *
   * `solveHelmertJoint` sets all three equal (used on pre-4.3, where a single
   * isotropic Scale is what the schema can carry). `solveHelmertSplit` sets
   * `xScale = yScale` from the horizontal fit and `zScale = 1` (used on 4.3,
   * where `IfcMapConversionScaled` can faithfully encode the asymmetry).
   */
  xScale: number;
  yScale: number;
  zScale: number;
  /** Rotation around Z in radians (θ) */
  rotation: number;
  /** Easting translation (E) */
  easting: number;
  /** Northing translation (N) */
  northing: number;
  /** Vertical translation / OrthogonalHeight (H) */
  height: number;
}

export type SurveySource =
  | { kind: "use-existing"; ifcSitePoint: PointPair }
  | {
      kind: "add-to-existing";
      ifcSitePoint: PointPair;
      userPoints: Array<PointPair>;
    }
  | { kind: "ignore-existing"; userPoints: Array<PointPair> };

export type SurveyMode = SurveySource["kind"];

/** UI-facing solve request: the mode plus whatever user-entered points the
 * panel collected. The IfcSite point pair is materialised downstream (it
 * requires projecting lat/lon through proj4, which we keep out of the UI). */
export interface SolveRequest {
  mode: SurveyMode;
  userPoints: Array<PointPair>;
}

export type HelmertError =
  | { kind: "no-points" }
  | { kind: "collinear-points" }
  /** Exactly two points, whose distances (metres) don't agree. */
  | { kind: "distance-mismatch"; local: number; target: number }
  /** Two points whose height differences (metres) don't agree. */
  | { kind: "height-mismatch"; local: number; target: number }
  | { kind: "solver-diverged" };

/**
 * Two solver entry points, picked by the caller based on what the file's
 * schema can faithfully encode:
 *
 * - **`solveHelmertJoint`** (used on pre-4.3): joint isotropic fit
 *   over `(S, θ, E, N, H)` with `Z' = S·z + H`. Sets all three scale
 *   axes equal, as the single-Scale schema does — no round-trip drift.
 *
 * - **`solveHelmertSplit`** (used on IFC 4.3): horizontal-only fit
 *   over `(S, θ, E, N)` with `Z' = z + H`, `H = mean(t.z − z)` closed-form.
 *   Sets `xScale = yScale = horizontal S`, `zScale = 1`. Geodesically
 *   correct: horizontal CSF doesn't pollute Z. Faithfully encodable on 4.3
 *   via `IfcMapConversionScaled`.
 *
 * Background on why the two: `S` exists to absorb the projected CRS's
 * combined scale factor — a horizontal-only effect (projections distort
 * XY metres but leave vertical metres alone). So both fits take `S` from XY
 * only: a wrong height must not change the horizontal scale and position.
 * They differ in Z: pre-4.3 schemas carry one isotropic Scale, so the joint
 * fit applies `S` to Z too; on 4.3 `zScale` stays 1.
 *
 * With exactly 1 point pair both branches fall back to a closed-form
 * single-point solver: `S = 1`, θ from the IFC TrueNorth direction,
 * translation derived directly.
 */

export interface SolverContext {
  /** Rotation fallback when there are not enough points (typically derived from IfcGeometricRepresentationContext.TrueNorth) */
  trueNorthRotation: number;
}

/**
 * Forward Helmert transform: maps a local IFC coordinate to its projected
 * CRS coordinate using a given set of parameters.
 *
 * Per IFC 4.3 spec for `IfcMapConversionScaled`: rotate first, then scale
 * each axis independently. With `xScale === yScale` the formula reduces
 * to the classical isotropic IFC4 Helmert (`X' = S·cos·x − S·sin·y + E`,
 * etc.); the per-axis form is a strict generalisation.
 */
export function applyHelmert(local: XYZ, parameters: HelmertParams): XYZ {
  const cos = Math.cos(parameters.rotation);
  const sin = Math.sin(parameters.rotation);
  return {
    x: parameters.xScale * (cos * local.x - sin * local.y) + parameters.easting,
    y:
      parameters.yScale * (sin * local.x + cos * local.y) + parameters.northing,
    z: parameters.zScale * local.z + parameters.height,
  };
}

/**
 * True when `parameters` represent a pure translation — zero rotation, unit
 * scales on every axis — within a tight floating-point tolerance. Drives
 * the IFC 4.3 `IfcRigidOperation` preserve-on-save path: the worker
 * dispatcher only preserves the entity type when this predicate holds, and
 * the save-card "Will write" indicator uses the same predicate to predict
 * the writer's choice.
 *
 * Tolerances are noise thresholds (1e-9), not user-meaningful precision —
 * any deliberate edit (a single drag in the rotation card, any non-1
 * scale entered manually) crosses them by many orders of magnitude.
 */
const ROTATION_EPSILON = 1e-9;
const SCALE_EPSILON = 1e-9;

export function isPureTranslation(parameters: HelmertParams): boolean {
  return (
    Math.abs(parameters.rotation) < ROTATION_EPSILON &&
    Math.abs(parameters.xScale - 1) < SCALE_EPSILON &&
    Math.abs(parameters.yScale - 1) < SCALE_EPSILON &&
    Math.abs(parameters.zScale - 1) < SCALE_EPSILON
  );
}

/**
 * Per-point misfit between a target and where the current Helmert
 * transform maps the local point. `magnitudeXY` is precomputed because
 * every consumer wants it (worst-point ranking, table sort, map labels).
 */
export interface Residual {
  dx: number;
  dy: number;
  dz: number;
  magnitudeXY: number;
}

export interface ResidualSummary {
  rmsXY: number;
  rmsZ: number;
  /** Index into the input residual array — matches the point's position. */
  worstIndex: number;
  worstMagnitudeXY: number;
}

/**
 * Per-point residuals against the *current* params (not the fitted ones).
 * Recomputed on every render so the table/chart stay meaningful when the
 * user nudges the anchor or rotation after a solve.
 */
export function computeResiduals(
  points: Array<PointPair>,
  params: HelmertParams,
): Array<Residual> {
  return points.map((p) => {
    const predicted = applyHelmert(p.local, params);
    const dx = p.target.x - predicted.x;
    const dy = p.target.y - predicted.y;
    const dz = p.target.z - predicted.z;
    return { dx, dy, dz, magnitudeXY: Math.hypot(dx, dy) };
  });
}

/**
 * Aggregate stats over a list of residuals. Returns `null` for an empty
 * list — RMSE of zero points is undefined, and the alternative (NaN
 * leaking into UI) is worse. Callers that already gate on length can
 * narrow with `if (!summary) return ...`.
 */
export function summarizeResiduals(
  residuals: Array<Residual>,
): ResidualSummary | null {
  if (residuals.length === 0) {
    return null;
  }

  let sumSqXY = 0;
  let sumSqZ = 0;
  let worstIndex = 0;
  let worstMagnitudeXY = -1;

  for (const [index, r] of residuals.entries()) {
    sumSqXY += r.dx * r.dx + r.dy * r.dy;
    sumSqZ += r.dz * r.dz;
    if (r.magnitudeXY > worstMagnitudeXY) {
      worstMagnitudeXY = r.magnitudeXY;
      worstIndex = index;
    }
  }

  return {
    rmsXY: Math.sqrt(sumSqXY / residuals.length),
    rmsZ: Math.sqrt(sumSqZ / residuals.length),
    worstIndex,
    worstMagnitudeXY,
  };
}

export function buildPointList(source: SurveySource): Array<PointPair> {
  switch (source.kind) {
    case "use-existing": {
      return [source.ifcSitePoint];
    }
    case "add-to-existing": {
      return [source.ifcSitePoint, ...source.userPoints];
    }
    case "ignore-existing": {
      return source.userPoints;
    }
  }
}

/**
 * Joint isotropic 5-parameter fit. Used on schemas that can only carry
 * one Scale field (IFC4 / 4 ADD2 / 2X3). Sets `xScale = yScale = zScale =
 * fitted S`, the model the file actually encodes, so save → re-read has no
 * drift.
 */
export function solveHelmertJoint(
  points: Array<PointPair>,
  context: SolverContext,
): Result<HelmertParams, HelmertError> {
  const [first, ...rest] = points;
  if (!first) {
    return err({ kind: "no-points" });
  }

  if (rest.length === 0) {
    return ok(solveSinglePointFallback(first, context));
  }

  const layoutError = checkLayout(points);
  if (layoutError) {
    return err(layoutError);
  }

  return solveLeastSquares(points, "joint");
}

/**
 * Split fit: horizontal-only 4-parameter fit for `(S, θ, E, N)` plus
 * closed-form `H = mean(t.z − z)` for vertical. Used on IFC 4.3, where
 * `IfcMapConversionScaled` can carry the asymmetry (`xScale = yScale =
 * fitted horizontal S`, `zScale = 1`). Geodesically clean: the projection's
 * combined scale factor (a horizontal-only effect) doesn't pollute Z.
 */
export function solveHelmertSplit(
  points: Array<PointPair>,
  context: SolverContext,
): Result<HelmertParams, HelmertError> {
  const [first, ...rest] = points;
  if (!first) {
    return err({ kind: "no-points" });
  }

  if (rest.length === 0) {
    return ok(solveSinglePointFallback(first, context));
  }

  const layoutError = checkLayout(points);
  if (layoutError) {
    return err(layoutError);
  }

  return solveLeastSquares(points, "split");
}

/**
 * Two points are enough for a fit, but always fit exactly: a typo would turn
 * into a wrong scale or rotation with zero residuals. So their distance must
 * agree within 0.1 % (UTM changes it by at most 0.04 %) plus 3 cm of survey
 * error, and their height difference within 10 cm. Three or more points must
 * not lie on a line.
 */
function checkLayout(points: ReadonlyArray<PointPair>): HelmertError | null {
  const [a, b] = points;
  if (points.length !== 2 || !a || !b) {
    return isXyRankDeficient(points) ? { kind: "collinear-points" } : null;
  }
  const local = Math.hypot(b.local.x - a.local.x, b.local.y - a.local.y);
  const target = Math.hypot(b.target.x - a.target.x, b.target.y - a.target.y);
  if (local < 1e-3) {
    return { kind: "collinear-points" };
  }
  if (Math.abs(target - local) > 0.001 * local + 0.03) {
    return { kind: "distance-mismatch", local, target };
  }
  const localZ = b.local.z - a.local.z;
  const targetZ = b.target.z - a.target.z;
  return Math.abs(targetZ - localZ) > 0.1
    ? { kind: "height-mismatch", local: localZ, target: targetZ }
    : null;
}

/**
 * True when the local XY layout has rank < 2 — points coincident or all on
 * a line. The 5-parameter Helmert can technically still find a unique fit
 * when target-line-direction is determined by the local-line-direction, but
 * rank-deficient inputs almost always mean user error (typo, copy-paste
 * mishap, or a misread that all points are at one survey marker). We refuse
 * rather than silently produce a fit whose perpendicular component is
 * driven by floating-point noise.
 *
 * Detection: closed-form eigenvalues of the 2×2 covariance matrix of
 * centred local XY. Rank-deficient ⇔ smaller eigenvalue is negligible
 * relative to the larger.
 */
function isXyRankDeficient(points: ReadonlyArray<PointPair>): boolean {
  let sumX = 0;
  let sumY = 0;

  for (const p of points) {
    sumX += p.local.x;
    sumY += p.local.y;
  }

  const cx = sumX / points.length;
  const cy = sumY / points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;

  for (const p of points) {
    const dx = p.local.x - cx;
    const dy = p.local.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const trace = sxx + syy;

  if (trace === 0) {
    // All points coincident in XY.
    return true;
  }

  const det = sxx * syy - sxy * sxy;
  // Eigenvalues of [[sxx, sxy], [sxy, syy]] are (trace ± √(trace² − 4det))/2.
  // Smaller-to-larger ratio = (trace − √disc) / (trace + √disc). Below 1e−6
  // means the smaller axis is six orders of magnitude tighter than the
  // larger — effectively a line.
  const disc = Math.max(0, trace * trace - 4 * det);
  const sqrtDisc = Math.sqrt(disc);
  const eigMin = (trace - sqrtDisc) / 2;
  const eigMax = (trace + sqrtDisc) / 2;

  return eigMin / eigMax < 1e-6;
}

/**
 * Single-point closed-form Helmert: identity scale, rotation = TrueNorth,
 * translation derived directly so the one (local, target) pair is fit
 * exactly. Used both as the inner fallback by the multi-point solvers
 * and as the canonical seed-construction primitive — file-load seeding
 * (IfcSite) and map-click anchoring both call this with a synthetic
 * `(local, target)` pair so the algebra lives in one place.
 */
export function solveSinglePointFallback(
  point: PointPair,
  context: SolverContext,
): HelmertParams {
  // Single-point branch can't fit a real scale factor — both local and
  // target are already in metres post-normalisation, so identity scale is
  // the natural choice. Multi-point fits will refine if needed.
  const S = 1;
  const theta = context.trueNorthRotation;
  const A = Math.cos(theta);
  const B = Math.sin(theta);

  return {
    xScale: S,
    yScale: S,
    zScale: S,
    rotation: theta,
    easting: point.target.x - A * point.local.x * S + B * point.local.y * S,
    northing: point.target.y - B * point.local.x * S - A * point.local.y * S,
    height: point.target.z - point.local.z * S,
  };
}

/**
 * Closed-form least-squares similarity fit. With both point sets centred on
 * their means, θ comes from the summed XY dot and cross products and S from
 * the ratio of the matching sums, so any rotation is found exactly, however
 * far it is from TrueNorth, and S is never negative.
 *
 * S always comes from XY only: a wrong height must not move the plan.
 * `joint`: one S for all axes (`Z' = S·z + H`). `split`: `Z' = z + H`.
 */
function solveLeastSquares(
  points: ReadonlyArray<PointPair>,
  kind: "joint" | "split",
): Result<HelmertParams, HelmertError> {
  const local = meanOf(points.map((p) => p.local));
  const target = meanOf(points.map((p) => p.target));

  let dot = 0;
  let cross = 0;
  let localXY = 0;
  for (const p of points) {
    const lx = p.local.x - local.x;
    const ly = p.local.y - local.y;
    const tx = p.target.x - target.x;
    const ty = p.target.y - target.y;
    dot += lx * tx + ly * ty;
    cross += lx * ty - ly * tx;
    localXY += lx * lx + ly * ly;
  }

  const rotation = Math.atan2(cross, dot);
  const scale = Math.hypot(dot, cross) / localXY;
  // Also false for NaN. Zero or less: the targets don't match the local layout.
  if (!(scale > 0) || !Number.isFinite(scale)) {
    return err({ kind: "solver-diverged" });
  }

  const zScale = kind === "joint" ? scale : 1;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return ok({
    xScale: scale,
    yScale: scale,
    zScale,
    rotation,
    easting: target.x - scale * (cos * local.x - sin * local.y),
    northing: target.y - scale * (sin * local.x + cos * local.y),
    height: target.z - zScale * local.z,
  });
}

/**
 * Shift E/N/H so the centre of the survey points stays where it was surveyed.
 * For a scale edited after a fit: with the fitted E/N kept, the model would
 * move by the scale change × its distance from the IFC origin.
 */
export function keepSurveyCentre(
  points: ReadonlyArray<PointPair>,
  parameters: HelmertParams,
): HelmertParams {
  const target = meanOf(points.map((p) => p.target));
  const now = applyHelmert(meanOf(points.map((p) => p.local)), parameters);
  return {
    ...parameters,
    easting: parameters.easting + target.x - now.x,
    northing: parameters.northing + target.y - now.y,
    height: parameters.height + target.z - now.z,
  };
}

function meanOf(points: ReadonlyArray<XYZ>): XYZ {
  const sum = { x: 0, y: 0, z: 0 };
  for (const p of points) {
    sum.x += p.x;
    sum.y += p.y;
    sum.z += p.z;
  }
  const n = points.length;
  return { x: sum.x / n, y: sum.y / n, z: sum.z / n };
}
