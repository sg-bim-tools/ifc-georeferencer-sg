// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/* eslint-disable @typescript-eslint/no-explicit-any,
                  @typescript-eslint/no-unsafe-assignment,
                  @typescript-eslint/no-unsafe-member-access,
                  @typescript-eslint/no-unsafe-argument,
                  @typescript-eslint/no-unsafe-return
*/

import { err, ok, type Result } from "neverthrow";
import {
  type IfcAPI,
  Handle,
  IFCAXIS2PLACEMENT3D,
  IFCCARTESIANPOINT,
  IFCDIMENSIONCOUNT,
  IFCDIRECTION,
  IFCGEOMETRICREPRESENTATIONCONTEXT,
  IFCLABEL,
  IFCLENGTHMEASURE,
  IFCLOCALPLACEMENT,
  IFCMAPCONVERSION,
  IFCPROJECTEDCRS,
  IFCREAL,
  IFCRIGIDOPERATION,
  IFCSITE,
} from "web-ifc";
import { emitLog } from "#lib/log";
import { deriveIfcMetresPerUnit } from "../metadata";
import {
  expressIDOf,
  mapConversionUnitFactor,
  rawValue,
  readMapConversionScale,
} from "../shared";
import { isUnrotatedXAxis } from "../../corenet-form";
import { writeGeorefIfc4 } from "./ifc4";
import {
  inSg,
  isSvy21CrsName,
  readSiteBoundary,
  readTriple,
} from "./corenetx-check";

/**
 * CORENET X Fix mode: move the real-world offset out of IfcMapConversion and
 * onto the root placements, so IfcSite.ObjectPlacement carries SVY21 E/N/H.
 *
 * IfcMapConversion maps local p to s·R·p + T (s = Scale; `$` = the unit
 * ratio, see `readMapConversionScale`). Every root IfcLocalPlacement
 * (PlacementRelTo = $) gets Location R·L0 + T/s and axes R × its own axes;
 * IfcMapConversion becomes E = N = H = 0, XAxis (1, 0), Scale unchanged;
 * IfcProjectedCRS Name becomes EPSG:3414; every context TrueNorth becomes
 * R × TrueNorth (Revit writes the grid rotation in both). So nothing moves
 * in the projected CRS. Moved placements and TrueNorths get NEW IfcCartesianPoint / IfcDirection /
 * IfcAxis2Placement3D entities: exporters share these, so editing one in
 * place would also move whatever else points at it.
 *
 * An IfcSite already in Singapore with no IfcMapConversion moves nothing: Fix
 * only adds IfcProjectedCRS EPSG:3414 and a zero IfcMapConversion.
 *
 * Everything is checked before anything is written; a refusal leaves the
 * model unchanged.
 */

export type SitePlacementFixError =
  | { kind: "schema-unsupported"; schema: string; message: string }
  | { kind: "multiple-sites"; count: number; message: string }
  | { kind: "no-site"; message: string }
  /** `count` IfcMapConversions, not exactly one with an IfcProjectedCRS. */
  | { kind: "no-map-conversion"; count?: number; message: string }
  | { kind: "unsupported-scaled-map-conversion"; message: string }
  | { kind: "invalid-map-conversion"; message: string }
  | { kind: "crs-not-svy21"; name: string | null; message: string }
  | {
      kind: "scale-not-one";
      scale: number;
      shiftMetres: number;
      message: string;
    }
  /** Already in this form, but with a Scale that isn't plain unit conversion. */
  | {
      kind: "scale-left-over";
      scale: number;
      shiftMetres: number;
      message: string;
    }
  | { kind: "site-already-in-sg"; message: string }
  | { kind: "boundary-already-in-sg"; message: string }
  | { kind: "invalid-placement"; placementId: number; message: string };

export interface SitePlacementFixSummary {
  /** False when the model was already in this form (nothing written). */
  changed: boolean;
  rootPlacementsMoved: number;
}

/** IfcSite placement as CORENET X reads it: Location in metres, x-axis angle. */
export interface SitePose {
  easting: number;
  northing: number;
  height: number;
  /** Angle of the placement's x-axis, degrees CCW from grid east. */
  rotation: number;
}

/**
 * What Fix would do, without writing (`planCorenetFix`). Same validation as
 * `moveGeorefToSite`: a refusal here is the refusal Fix would give.
 */
export interface CorenetFixPlan {
  /** False when the model is already in this form (Fix writes nothing). */
  changed: boolean;
  rootPlacementsMoved: number;
  /** The IfcSite placement now and after Fix; null if it can't be read. */
  site: { now: SitePose; after: SitePose } | null;
  /** True when the IfcSite placement lands in Singapore after Fix. */
  siteInSgAfter: boolean;
  /** The turn applied to the root placements and TrueNorth, degrees. */
  rotation: number;
  /** Context TrueNorths that turn with it. */
  trueNorthsTurned: number;
}

type Vec3 = [number, number, number];

const TARGET_CRS_NAME = "EPSG:3414";

/** Dry run of `moveGeorefToSite`: the refusal, or the exact Now → After. */
export function planCorenetFix(
  ifcAPI: IfcAPI,
  modelID: number,
): Result<CorenetFixPlan, SitePlacementFixError> {
  return prepareFix(ifcAPI, modelID).map((prepared) => prepared.plan);
}

export function moveGeorefToSite(
  ifcAPI: IfcAPI,
  modelID: number,
): Result<SitePlacementFixSummary, SitePlacementFixError> {
  return prepareFix(ifcAPI, modelID).map((prepared) => {
    if (prepared.plan.changed) {
      prepared.write();
    }
    return {
      changed: prepared.plan.changed,
      rootPlacementsMoved: prepared.plan.rootPlacementsMoved,
    };
  });
}

/**
 * Check and read everything; return the plan and a `write` that applies it.
 * Nothing is written until `write` is called.
 */
function prepareFix(
  ifcAPI: IfcAPI,
  modelID: number,
): Result<{ plan: CorenetFixPlan; write: () => void }, SitePlacementFixError> {
  const schema = ifcAPI.GetModelSchema(modelID);
  if (schema === "IFC2X3") {
    return err({
      kind: "schema-unsupported",
      schema,
      message: `${schema} model: IFC4 required to move georeferencing onto the IfcSite placement.`,
    });
  }

  const siteCount = ifcAPI.GetLineIDsWithType(modelID, IFCSITE).size();
  if (siteCount === 0) {
    return err({ kind: "no-site", message: "The model has no IfcSite." });
  }
  if (siteCount > 1) {
    return err({
      kind: "multiple-sites",
      count: siteCount,
      message: `The model has ${siteCount} IfcSites; CORENET X needs exactly one. Fix the model first.`,
    });
  }

  const toMetres = deriveIfcMetresPerUnit(ifcAPI, modelID);
  const siteNow = readSitePose(ifcAPI, modelID, toMetres);
  const mapConversions = resolvableLines(ifcAPI, modelID, IFCMAPCONVERSION);
  if (
    mapConversions.length === 0 &&
    resolvableLines(ifcAPI, modelID, IFCRIGIDOPERATION).length === 0 &&
    siteNow != null &&
    poseInSg(siteNow.pose)
  ) {
    return prepareZeroConversion(ifcAPI, modelID, toMetres, siteNow.pose);
  }
  const mc = mapConversions[0];
  const crsID = mc ? expressIDOf(mc.TargetCRS) : null;
  if (
    mapConversions.length !== 1 ||
    !mc ||
    crsID == null ||
    ifcAPI.GetLineType(modelID, crsID) !== IFCPROJECTEDCRS
  ) {
    // Not "place it first": the IfcSite is already placed.
    if (siteNow != null && poseInSg(siteNow.pose)) {
      return siteAlreadyInSg();
    }
    return err({
      kind: "no-map-conversion",
      count: mapConversions.length,
      message:
        mapConversions.length > 1
          ? `The model has ${mapConversions.length} IfcMapConversions; expected one.`
          : "The model has no IfcMapConversion with an IfcProjectedCRS.",
    });
  }
  if (ifcAPI.GetLineType(modelID, mc.expressID) !== IFCMAPCONVERSION) {
    return err({
      kind: "unsupported-scaled-map-conversion",
      message:
        "The model uses IfcMapConversionScaled (per-axis FactorX/Y/Z), which Fix mode does not support.",
    });
  }
  const crs = ifcAPI.GetLine(modelID, crsID, false);
  const crsName =
    rawValue(crs.Name) == null ? null : String(rawValue(crs.Name));
  const eastings = numberOr(mc.Eastings, 0);
  const northings = numberOr(mc.Northings, 0);
  const height = numberOr(mc.OrthogonalHeight, 0);
  const abscissa = numberOr(mc.XAxisAbscissa, 1);
  const ordinate = numberOr(mc.XAxisOrdinate, 0);
  const mapUnitID = expressIDOf(crs.MapUnit);
  const { scale, scaleUnset, mapUnitMetresPerUnit } = readMapConversionScale(
    mc.Scale,
    mapUnitID == null ? null : ifcAPI.GetLine(modelID, mapUnitID, false),
    toMetres,
  );
  const norm = Math.hypot(abscissa, ordinate);
  if (
    ![eastings, northings, height, scale, norm].every((v) =>
      Number.isFinite(v),
    ) ||
    scale <= 0 ||
    norm === 0
  ) {
    return err({
      kind: "invalid-map-conversion",
      message: `IfcMapConversion has unusable values (Scale ${scale}, XAxis (${abscissa}, ${ordinate})); fix the export first.`,
    });
  }

  const alreadyDone =
    eastings === 0 &&
    northings === 0 &&
    height === 0 &&
    abscissa === 1 &&
    ordinate === 0;
  // Fix moves every root placement unless IfcMapConversion is the identity
  // (rotation up to float noise, as `isCorenetSiteForm`).
  const movesPlacements = !(
    eastings === 0 &&
    northings === 0 &&
    height === 0 &&
    isUnrotatedXAxis(abscissa, ordinate)
  );
  // A wrong name on a zero IfcMapConversion is only a label: the IfcSite holds
  // the SVY21 E/N, so Fix renames it.
  if (
    !isSvy21CrsName(crsName) &&
    (movesPlacements || siteNow == null || !poseInSg(siteNow.pose))
  ) {
    return err({
      kind: "crs-not-svy21",
      name: crsName,
      message: `IfcProjectedCRS is '${crsName ?? "unnamed"}', not SVY21 (EPSG:3414).`,
    });
  }
  // The IfcSite already carries SVY21 E/N: applying IfcMapConversion on top
  // (offset, height or rotation) would move the model twice.
  if (movesPlacements && siteNow != null && poseInSg(siteNow.pose)) {
    return siteAlreadyInSg();
  }
  // The SITEBOUNDARY (as the check reads it) is already at SVY21: Fix would
  // shift it by the IfcMapConversion while every check still passes.
  const boundaryXY = movesPlacements
    ? readSiteBoundary(ifcAPI, modelID, toMetres).xy
    : null;
  if (boundaryXY != null && inSg(boundaryXY[0], boundaryXY[1])) {
    return err({
      kind: "boundary-already-in-sg",
      message:
        "SITEBOUNDARY already has Singapore coordinates and IfcMapConversion would move it again. Re-export with the SVY21 E/N on the IfcSite.",
    });
  }
  const geometricScale =
    scale / mapConversionUnitFactor(toMetres, mapUnitMetresPerUnit);
  // Version 1.0.0 wrote E/N ÷ Scale on the IfcSite and left the Scale here:
  // every check passes, but the IfcSite is off. 1 cm, not 1 mm: a Scale of
  // 0.001 stored in 32 bits is 2 mm off in Singapore and harmless.
  if (!movesPlacements && siteNow != null && poseInSg(siteNow.pose)) {
    const { easting, northing, height: siteHeight } = siteNow.pose;
    const leftOver =
      Math.abs(geometricScale - 1) * Math.hypot(easting, northing, siteHeight);
    if (leftOver > 0.01) {
      return err({
        kind: "scale-left-over",
        scale: geometricScale,
        shiftMetres: leftOver,
        message: `IfcMapConversion is zero but scales the model by ${geometricScale}: the IfcSite may be ${leftOver.toFixed(3)} m off.`,
      });
    }
  }
  if (alreadyDone && crsName === TARGET_CRS_NAME) {
    return ok({
      plan: {
        changed: false,
        rootPlacementsMoved: 0,
        site: siteNow && { now: siteNow.pose, after: siteNow.pose },
        siteInSgAfter: siteNow != null && poseInSg(siteNow.pose),
        rotation: 0,
        trueNorthsTurned: 0,
      },
      write: () => {
        // Already in the CORENET X form: nothing to write.
      },
    });
  }

  // R from (XAxisAbscissa, XAxisOrdinate), normalised; T/s in project units.
  const cos = abscissa / norm;
  const sin = ordinate / norm;
  const rotate = (v: Vec3): Vec3 => [
    cos * v[0] - sin * v[1],
    sin * v[0] + cos * v[1],
    v[2],
  ];
  const toProjectUnits = mapToProjectUnits(scale);
  const shift: Vec3 = [
    toProjectUnits(eastings),
    toProjectUnits(northings),
    toProjectUnits(height),
  ];
  // A Scale other than plain unit conversion (a survey fit's 1.0002) stays
  // behind in IfcMapConversion, so E/N ÷ Scale on the IfcSite is not the real
  // E/N. CORENET X reads the IfcSite only: refuse beyond 1 mm.
  const shiftMetres = Math.hypot(
    shift[0] * toMetres - eastings * mapUnitMetresPerUnit,
    shift[1] * toMetres - northings * mapUnitMetresPerUnit,
    shift[2] * toMetres - height * mapUnitMetresPerUnit,
  );
  if (shiftMetres > 0.001) {
    return err({
      kind: "scale-not-one",
      scale: geometricScale,
      shiftMetres,
      message: `IfcMapConversion scales the model by ${geometricScale}; the IfcSite would land ${shiftMetres.toFixed(3)} m off. Set Scale to 1 first.`,
    });
  }

  // Read everything before writing anything.
  const moves: Array<{
    placement: any;
    location: Vec3;
    axis: Vec3;
    refDirection: Vec3;
  }> = [];
  for (const placement of alreadyDone ? [] : rootPlacements(ifcAPI, modelID)) {
    const relativeID = expressIDOf(placement.RelativePlacement);
    if (relativeID == null) {
      return err({
        kind: "invalid-placement",
        placementId: placement.expressID,
        message: `Root IfcLocalPlacement #${placement.expressID} has no RelativePlacement.`,
      });
    }
    const relative = ifcAPI.GetLine(modelID, relativeID, false);
    const location = rotate(
      readTriple(ifcAPI, modelID, relative.Location, [0, 0, 0]),
    );
    moves.push({
      placement,
      location: [
        location[0] + shift[0],
        location[1] + shift[1],
        location[2] + shift[2],
      ] as Vec3,
      axis: rotate(readTriple(ifcAPI, modelID, relative.Axis, [0, 0, 1])),
      refDirection: rotate(
        readTriple(ifcAPI, modelID, relative.RefDirection, [1, 0, 0]),
      ),
    });
  }
  const isRotated = !(cos === 1 && sin === 0);
  const norths =
    isRotated && !alreadyDone ? readTrueNorths(ifcAPI, modelID) : [];

  const siteMove = moves.find(
    (move) => move.placement.expressID === siteNow?.placementID,
  );
  const siteAfter: SitePose | null =
    siteNow &&
    (siteMove
      ? poseFrom(siteMove.location, siteMove.refDirection, toMetres)
      : siteNow.pose);
  const plan: CorenetFixPlan = {
    changed: true,
    rootPlacementsMoved: moves.length,
    site: siteNow && siteAfter && { now: siteNow.pose, after: siteAfter },
    siteInSgAfter: siteAfter != null && poseInSg(siteAfter),
    rotation: (Math.atan2(sin, cos) * 180) / Math.PI,
    trueNorthsTurned: norths.length,
  };

  const write = () => {
    for (const move of moves) {
      const point = ifcAPI.CreateIfcEntity(
        modelID,
        IFCCARTESIANPOINT,
        move.location.map((v) =>
          ifcAPI.CreateIfcType(modelID, IFCLENGTHMEASURE, v),
        ),
      );
      const relative = ifcAPI.CreateIfcEntity(
        modelID,
        IFCAXIS2PLACEMENT3D,
        point,
        newDirection(ifcAPI, modelID, move.axis),
        newDirection(ifcAPI, modelID, move.refDirection),
      );
      // WriteLine writes the nested new entities first and assigns their ids.
      ifcAPI.WriteLine(modelID, relative);
      move.placement.RelativePlacement = new Handle(relative.expressID);
      writeLine(ifcAPI, modelID, move.placement);
    }

    // TrueNorth: one new IfcDirection per old one (contexts that shared it
    // keep sharing the new one); the old entity is left as it was.
    const newNorths = new Map<number, number>();
    for (const { context, directionID, ratios } of norths) {
      let newID = newNorths.get(directionID);
      if (newID === undefined) {
        const [x = 0, y = 0, z] = ratios;
        const [rx, ry] = rotate([x, y, 0]);
        const direction = newDirection(
          ifcAPI,
          modelID,
          z === undefined ? [rx, ry] : [rx, ry, z],
        );
        ifcAPI.WriteLine(modelID, direction);
        newID = direction.expressID as number;
        newNorths.set(directionID, newID);
      }
      context.TrueNorth = new Handle(newID);
      // Numeric attributes re-created: the browser web-ifc build rejects
      // the wrappers GetLine returns.
      context.CoordinateSpaceDimension = ifcAPI.CreateIfcType(
        modelID,
        IFCDIMENSIONCOUNT,
        Number(rawValue(context.CoordinateSpaceDimension)),
      );
      if (rawValue(context.Precision) != null) {
        context.Precision = ifcAPI.CreateIfcType(
          modelID,
          IFCREAL,
          Number(rawValue(context.Precision)),
        );
      }
      writeLine(ifcAPI, modelID, context);
    }

    if (!alreadyDone) {
      const length = (v: number) =>
        ifcAPI.CreateIfcType(modelID, IFCLENGTHMEASURE, v);
      const real = (v: number) => ifcAPI.CreateIfcType(modelID, IFCREAL, v);
      mc.Eastings = length(0);
      mc.Northings = length(0);
      mc.OrthogonalHeight = length(0);
      mc.XAxisAbscissa = real(1);
      mc.XAxisOrdinate = real(0);
      // Scale unchanged ($ stays $); re-created so the browser build accepts it.
      mc.Scale = scaleUnset ? null : real(scale);
      writeLine(ifcAPI, modelID, mc);
    }
    if (crsName !== TARGET_CRS_NAME) {
      crs.Name = ifcAPI.CreateIfcType(modelID, IFCLABEL, TARGET_CRS_NAME);
      if (!isSvy21CrsName(crsName)) {
        // They describe the old CRS.
        crs.Description = null;
        crs.GeodeticDatum = null;
        crs.MapProjection = null;
        crs.MapZone = null;
      }
      writeLine(ifcAPI, modelID, crs);
    }

    emitLog({
      source: "worker",
      message: `Moved IfcMapConversion offset onto ${moves.length} root placement(s) (IfcSite included) and ${norths.length} context TrueNorth(s); IfcMapConversion zeroed, IfcProjectedCRS named ${TARGET_CRS_NAME}`,
    });
  };
  return ok({ plan, write });
}

function siteAlreadyInSg(): Result<never, SitePlacementFixError> {
  return err({
    kind: "site-already-in-sg",
    message:
      "IfcSite already has Singapore coordinates and the file has an IfcMapConversion or IfcRigidOperation on top; applying it could move the model twice. Fix the export first.",
  });
}

/**
 * The IfcSite carries the SVY21 E/N and there is no IfcMapConversion: name the
 * CRS and add a zero IfcMapConversion. No placement moves.
 */
function prepareZeroConversion(
  ifcAPI: IfcAPI,
  modelID: number,
  toMetres: number,
  pose: SitePose,
): Result<{ plan: CorenetFixPlan; write: () => void }, SitePlacementFixError> {
  const nameOf = (line: any): string | null =>
    rawValue(line?.Name) == null ? null : String(rawValue(line.Name));
  // Any SVY21 one counts, as in Check.
  const all = resolvableLines(ifcAPI, modelID, IFCPROJECTEDCRS);
  const crs = all.find((line) => isSvy21CrsName(nameOf(line))) ?? all[0];
  const verticalDatum = rawValue(crs?.VerticalDatum);
  return ok({
    plan: {
      changed: true,
      rootPlacementsMoved: 0,
      site: { now: pose, after: pose },
      siteInSgAfter: true,
      rotation: 0,
      trueNorthsTurned: 0,
    },
    write: () => {
      writeGeorefIfc4(
        ifcAPI,
        modelID,
        3414,
        verticalDatum == null ? null : String(verticalDatum),
        {
          easting: 0,
          northing: 0,
          height: 0,
          rotation: 0,
          xScale: 1,
          yScale: 1,
          zScale: 1,
        },
        toMetres,
      );
      emitLog({
        source: "worker",
        message: `Added IfcProjectedCRS ${TARGET_CRS_NAME} and a zero IfcMapConversion; the IfcSite placement already holds the position`,
      });
    },
  });
}

/** The single IfcSite's placement (Location + x-axis), if readable. */
function readSitePose(
  ifcAPI: IfcAPI,
  modelID: number,
  toMetres: number,
): { placementID: number; pose: SitePose } | null {
  try {
    const site = ifcAPI.GetLine(
      modelID,
      ifcAPI.GetLineIDsWithType(modelID, IFCSITE).get(0),
      false,
    );
    const placementID = expressIDOf(site?.ObjectPlacement);
    if (
      placementID == null ||
      ifcAPI.GetLineType(modelID, placementID) !== IFCLOCALPLACEMENT
    ) {
      return null;
    }
    const placement = ifcAPI.GetLine(modelID, placementID, false);
    const relativeID = expressIDOf(placement.RelativePlacement);
    if (relativeID == null) {
      return null;
    }
    const relative = ifcAPI.GetLine(modelID, relativeID, false);
    return {
      placementID,
      pose: poseFrom(
        readTriple(ifcAPI, modelID, relative.Location, [0, 0, 0]),
        readTriple(ifcAPI, modelID, relative.RefDirection, [1, 0, 0]),
        toMetres,
      ),
    };
  } catch {
    return null;
  }
}

function poseFrom(
  location: Vec3,
  refDirection: Vec3,
  toMetres: number,
): SitePose {
  return {
    easting: location[0] * toMetres,
    northing: location[1] * toMetres,
    height: location[2] * toMetres,
    rotation: (Math.atan2(refDirection[1], refDirection[0]) * 180) / Math.PI,
  };
}

function poseInSg(pose: SitePose): boolean {
  return inSg(pose.easting, pose.northing);
}

/**
 * Map units → project units (÷ Scale). When 1/Scale is a power of ten
 * (mm, cm, … projects), multiply instead so 30381.101 m reads 30381101 mm,
 * not 30381100.999999996.
 */
function mapToProjectUnits(scale: number): (v: number) => number {
  const inverse = Math.round(1 / scale);
  const powerOfTen =
    inverse >= 1 &&
    10 ** Math.round(Math.log10(inverse)) === inverse &&
    Math.abs(1 / scale - inverse) <= 1e-9 * inverse;
  return powerOfTen ? (v) => v * inverse : (v) => v / scale;
}

/** Every IfcGeometricRepresentationContext (not sub-context) with a TrueNorth. */
function readTrueNorths(
  ifcAPI: IfcAPI,
  modelID: number,
): Array<{ context: any; directionID: number; ratios: Array<number> }> {
  const result = [];
  for (const context of resolvableLines(
    ifcAPI,
    modelID,
    IFCGEOMETRICREPRESENTATIONCONTEXT,
    false,
  )) {
    const directionID = expressIDOf(context.TrueNorth);
    if (directionID == null) {
      continue;
    }
    const direction = ifcAPI.GetLine(modelID, directionID, false);
    const ratios = ((direction.DirectionRatios ?? []) as Array<unknown>).map(
      (ratio) => Number(rawValue(ratio)),
    );
    result.push({ context, directionID, ratios });
  }
  return result;
}

function newDirection(ifcAPI: IfcAPI, modelID: number, v: Array<number>): any {
  return ifcAPI.CreateIfcEntity(
    modelID,
    IFCDIRECTION,
    v.map((ratio) => ifcAPI.CreateIfcType(modelID, IFCREAL, ratio)),
  );
}

/** WriteLine rejects `undefined` attributes; absent optionals must be null. */
function writeLine(ifcAPI: IfcAPI, modelID: number, line: any): void {
  for (const key of Object.keys(line)) {
    if (line[key] === undefined) {
      line[key] = null;
    }
  }
  ifcAPI.WriteLine(modelID, line);
}

/** IfcLocalPlacements with PlacementRelTo = $. */
function rootPlacements(ifcAPI: IfcAPI, modelID: number): Array<any> {
  return resolvableLines(ifcAPI, modelID, IFCLOCALPLACEMENT).filter(
    (line) => expressIDOf(line.PlacementRelTo) == null,
  );
}

/** Lines of a type (subtypes included unless told not to) that GetLine can resolve. */
function resolvableLines(
  ifcAPI: IfcAPI,
  modelID: number,
  type: number,
  includeInherited = true,
): Array<any> {
  const ids = ifcAPI.GetLineIDsWithType(modelID, type, includeInherited);
  const lines: Array<any> = [];
  for (let index = 0; index < ids.size(); index++) {
    try {
      // web-ifc keeps deleted ids in the type index; GetLine then fails.
      const line = ifcAPI.GetLine(modelID, ids.get(index), false);
      if (line) {
        lines.push(line);
      }
    } catch {
      // deleted earlier in this session — skip
    }
  }
  return lines;
}

function numberOr(value: unknown, fallback: number): number {
  const raw = rawValue(value);
  return raw == null ? fallback : Number(raw);
}
