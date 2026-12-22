/**
 * Pure decisions behind the CORENET X card. Kept out of the React hook so
 * they can be tested without a DOM.
 */

import type {
  CorenetCheck,
  CorenetCheckId,
  CorenetCheckResult,
  CorenetFixPlan,
  SitePlacementFixError,
} from "#modules/ifc/worker";

export type CorenetTab = "check" | "fix";

/** "fixed": Fix ran on the open model. "must-reload": it threw part-way. */
export type FixState = "none" | "fixed" | "must-reload";

/** `planCorenetFix` result in plain form. */
export type PlanOutcome =
  | { ok: true; value: CorenetFixPlan }
  | { ok: false; error: SitePlacementFixError };

/**
 * What the one green button in the pinned Save strip does. "georef" is the
 * existing Save (writes IfcMapConversion), unchanged.
 */
export type SaveStripMode =
  | { kind: "georef" }
  | {
      kind: "fix";
      canFix: boolean;
      note: "will-write" | "refused" | "nothing" | "checking";
    }
  | { kind: "fixed" }
  | { kind: "must-reload" }
  /** Opened already in CORENET X form: nothing for the Save to write. */
  | { kind: "already" };

export function deriveSaveStripMode(arguments_: {
  tab: CorenetTab;
  fixState: FixState;
  status: CorenetCheckResult["status"] | null;
  plan: PlanOutcome | null;
  clickRefusal: SitePlacementFixError | null;
  /** The model reads in CORENET X form (`siteFormOrigin`). */
  isSiteForm?: boolean;
}): SaveStripMode {
  const { tab, fixState, status, plan, clickRefusal, isSiteForm } = arguments_;
  if (fixState === "must-reload") {
    return { kind: "must-reload" };
  }
  if (fixState === "fixed") {
    return { kind: "fixed" };
  }
  if (tab !== "fix" || status === "na") {
    return isSiteForm ? { kind: "already" } : { kind: "georef" };
  }
  if (plan === null) {
    return { kind: "fix", canFix: false, note: "checking" };
  }
  if (clickRefusal || !plan.ok) {
    return { kind: "fix", canFix: false, note: "refused" };
  }
  if (!plan.value.changed) {
    return { kind: "fix", canFix: false, note: "nothing" };
  }
  return { kind: "fix", canFix: true, note: "will-write" };
}

/**
 * Fix-tab advice when Fix has no E/N to move onto the IfcSite (no
 * IfcMapConversion, or a zero one with the IfcSite outside SG), else null.
 * "place-first": place with Reference point, Save, then Fix.
 * "re-export": the SITEBOUNDARY is already at SVY21 but the IfcSite isn't,
 * so the geometry is placed; placing it again would be wrong.
 */
export function deriveNoOffsetAdvice(
  check: CorenetCheckResult,
  plan: PlanOutcome,
  siteHasMapCoordinates = false,
): "place-first" | "re-export" | null {
  const siteInSg = isSiteInSg(check);
  // A plan that moves no placement (at most renames the CRS) leaves the
  // site where it is, so it gets the same advice as a zero conversion.
  const nothingToMove = plan.ok
    ? (!plan.value.changed || plan.value.rootPlacementsMoved === 0) && !siteInSg
    : plan.error.kind === "no-map-conversion";
  if (!nothingToMove) {
    return null;
  }
  return (check.boundaryInSg || siteHasMapCoordinates) && !siteInSg
    ? "re-export"
    : "place-first";
}

/** The IfcSite placement passes the "Site lands in Singapore" check. */
export function isSiteInSg(check: CorenetCheckResult): boolean {
  return check.checks.some((row) => row.id === "site-in-sg" && row.pass);
}

/**
 * The check rows as they will read after Fix: the CRS is named EPSG:3414,
 * and site-in-sg passes exactly when the IfcSite placement lands in
 * Singapore after Fix (it can also turn to fail).
 * Everything else is unchanged by Fix.
 */
export function predictChecksAfterFix(
  checks: ReadonlyArray<CorenetCheck>,
  plan: CorenetFixPlan,
): Array<CorenetCheck> {
  return checks.map((check) => {
    if (check.id === "crs-svy21") {
      return { ...check, pass: true };
    }
    if (check.id === "site-in-sg") {
      return { ...check, pass: plan.siteInSgAfter };
    }
    return check;
  });
}

export type CorenetBadge =
  | { kind: "checking" }
  | { kind: "check-failed" }
  | { kind: "reload" }
  | { kind: "na" }
  | { kind: "pass" }
  | { kind: "failing"; count: number };

export function deriveBadge(
  check: CorenetCheckResult | null,
  fixState: FixState,
  checkFailed = false,
): CorenetBadge {
  if (fixState === "must-reload") {
    return { kind: "reload" };
  }
  if (check === null) {
    return { kind: checkFailed ? "check-failed" : "checking" };
  }
  if (check.status === "na") {
    return { kind: "na" };
  }
  const count = check.checks.filter((row) => !row.pass).length;
  return count === 0 ? { kind: "pass" } : { kind: "failing", count };
}

/** Rows that failed before and pass now (they pop in after a Fix). */
export function flippedToPass(
  before: ReadonlyArray<CorenetCheck>,
  after: ReadonlyArray<CorenetCheck>,
): Array<CorenetCheckId> {
  return after
    .filter(
      (row) => row.pass && before.some((old) => old.id === row.id && !old.pass),
    )
    .map((row) => row.id);
}
