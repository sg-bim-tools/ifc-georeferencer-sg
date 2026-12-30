import clsx from "clsx";
import type { ReactNode } from "react";
import {
  Button as AriaButton,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from "react-aria-components";
import type {
  CorenetCheckId,
  CorenetCheckResult,
  SitePlacementFixError,
} from "#modules/ifc/worker";
import {
  deriveBadge,
  deriveNoOffsetAdvice,
  isSiteInSg,
  type CorenetTab,
  type FixState,
  type PlanOutcome,
} from "#state/corenet-panel";
import { Button } from "../../input/button";
import { Card } from "../card";
import { LINK } from "../../ui-classes";
import { CheckRow, CheckRowsSkeleton } from "./corenet-card/check-row";
import { CHECK_LABELS, refusalText } from "./corenet-card/copy";
import { nextStep, reexportAdvice } from "./corenet-card/next-step";
import { FixPreview } from "./corenet-card/fix-preview";
import {
  CheckMark,
  CrossMark,
  ReloadIcon,
  StopIcon,
  WarnIcon,
  WrenchIcon,
} from "./corenet-card/icons";

/** Green notice after a write: the Fix, or a Check-tab Save that made Fix possible. */
export type CorenetNotice =
  | { kind: "fixed"; stillFailing: CorenetCheckId | null }
  | { kind: "georef-saved" };

interface CorenetCardProps {
  filename: string;
  /** Null while the check runs, or when it broke (`checkFailed`). */
  check: CorenetCheckResult | null;
  checkFailed: boolean;
  onRetryCheck: () => void;
  /** Fix dry run; null while it runs. */
  plan: PlanOutcome | null;
  tab: CorenetTab;
  onTabChange: (tab: CorenetTab) => void;
  fixState: FixState;
  /** A refusal found only when Fix was pressed (model unchanged). */
  clickRefusal: SitePlacementFixError | null;
  notice: CorenetNotice | null;
  /** Rows that just flipped to pass (they pop in). */
  flipped: ReadonlyArray<CorenetCheckId>;
  /** The IfcSite has map-size coordinates and no IfcMapConversion moves it. */
  siteHasMapCoordinates: boolean;
  onReload: () => void;
  onGoToReferencePoint: () => void;
  /** A Fix or a save is running: the tabs (and so the Save job) stay put. */
  isBusy?: boolean;
}

const TAB_CLASS =
  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-center text-slate-600 dark:text-slate-400 outline-none transition-[background-color,color,box-shadow] duration-150 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-hovered:text-slate-900 dark:data-hovered:text-slate-100 data-selected:bg-white dark:data-selected:bg-slate-900 data-selected:text-accent-700 dark:data-selected:text-accent-400 data-selected:shadow-sm data-disabled:cursor-not-allowed data-disabled:opacity-50 data-disabled:data-hovered:text-slate-600 dark:data-disabled:data-hovered:text-slate-400";

/**
 * CORENET X card, first in the sidebar: is the model OK for CORENET X
 * (Check), and what Fix would change. Pure props; the worker calls live in
 * `use-corenet.ts`.
 */
export function CorenetCard({
  filename,
  check,
  checkFailed,
  onRetryCheck,
  plan,
  tab,
  onTabChange,
  fixState,
  clickRefusal,
  notice,
  flipped,
  siteHasMapCoordinates,
  onReload,
  onGoToReferencePoint,
  isBusy = false,
}: CorenetCardProps) {
  const header = {
    title: "CORENET X",
    headerAside: (
      <CorenetBadge
        check={check}
        fixState={fixState}
        checkFailed={checkFailed}
      />
    ),
    help: (
      <>
        <p>
          CORENET X reads the site position from the <b>IfcSite placement</b>,
          not from IfcMapConversion.
        </p>
        <p>
          <b>Check</b> never changes the file. <b>Fix</b> moves E, N, height and
          rotation from IfcMapConversion onto the IfcSite and downloads a new
          file.
        </p>
      </>
    ),
  };

  if (fixState === "must-reload") {
    return (
      <Card {...header}>
        <div
          role="alert"
          className="cx-rise flex flex-col gap-2 rounded-md border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2">
            <StopIcon className="mt-px flex-none" />
            <div className="space-y-1.5">
              <p className="text-[13px] leading-[18px]">
                <b>The fix stopped part-way. Reload the file before saving.</b>
              </p>
              <p>
                Nothing was downloaded. {filename} on your computer is
                unchanged.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onPress={onReload}
            className="ml-[22px] self-start"
          >
            <ReloadIcon />
            Reload {filename}
          </Button>
        </div>
      </Card>
    );
  }

  const isNotSg = check?.status === "na";
  const isFixed = fixState === "fixed";
  // Fix would write AND land the IfcSite in Singapore (the site-in-sg tip
  // points to Fix only then).
  const fixPossible =
    plan?.ok === true &&
    plan.value.changed &&
    plan.value.siteInSgAfter &&
    clickRefusal === null;
  // "Place first" only when nothing is at SVY21 yet (else: re-export).
  const noMapConversion =
    plan?.ok === false &&
    plan.error.kind === "no-map-conversion" &&
    check !== null &&
    deriveNoOffsetAdvice(check, plan, siteHasMapCoordinates) === "place-first";
  // Placed by its own E/N, right or wrong: only a re-export changes that.
  const siteIsPlaced =
    siteHasMapCoordinates || (check !== null && isSiteInSg(check));

  let disabledTabs: Array<CorenetTab> = [];
  if (isBusy) {
    disabledTabs = ["check", "fix"];
  } else if (isNotSg || check === null) {
    disabledTabs = ["fix"];
  }

  const fixLink = (
    <AriaButton
      className={LINK}
      onPress={() => {
        onTabChange("fix");
      }}
    >
      Fix
    </AriaButton>
  );

  function rows(withNextSteps: boolean): ReactNode {
    if (!check && checkFailed) {
      return (
        <AmberNotice>
          <p role="alert">
            <b>The check couldn't run on this file.</b> See the diagnostics
            log.
          </p>
          <Button size="sm" variant="secondary" onPress={onRetryCheck}>
            <ReloadIcon />
            Try again
          </Button>
        </AmberNotice>
      );
    }
    if (!check) {
      return <CheckRowsSkeleton />;
    }
    return (
      <ul className="motion-fade-in flex flex-col">
        {check.checks.map((row) => {
          const flipIndex = flipped.includes(row.id)
            ? check.checks.indexOf(row)
            : null;
          return (
            <CheckRow
              key={row.id}
              check={row}
              flipIndex={flipIndex}
              nextStep={
                withNextSteps && !row.pass
                  ? nextStep(row.id, {
                      fixPossible: fixPossible && !isFixed,
                      noMapConversion,
                      siteIsPlaced,
                      needsIfc4:
                        plan?.ok === false &&
                        plan.error.kind === "schema-unsupported",
                      scaleNotOne:
                        plan?.ok === false &&
                        plan.error.kind === "scale-not-one",
                      fixLink,
                    })
                  : null
              }
            />
          );
        })}
      </ul>
    );
  }

  const noticeNode = notice && (
    <div
      role="status"
      className="cx-rise rounded-md border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/40 px-3 py-2 text-xs text-green-800 dark:text-green-200"
    >
      <div className="flex items-start gap-2">
        <CheckMark size={14} className="mt-px flex-none" />
        {notice.kind === "fixed" ? (
          <div className="space-y-1.5">
            <p>
              <b>Fixed.</b>{" "}
              <span className="font-mono">corenetx-{filename}</span> downloaded.
              {notice.stillFailing && (
                <>
                  {" "}
                  <b>{CHECK_LABELS[notice.stillFailing]}</b> still fails.
                </>
              )}
            </p>
            <p>Placement cards are locked. Reload the file to change them.</p>
          </div>
        ) : (
          <p>
            <span className="font-mono">ifc-georeferencer-{filename}</span>{" "}
            downloaded. IfcMapConversion is in place, so {fixLink} is ready.
          </p>
        )}
      </div>
    </div>
  );

  return (
    <Card {...header}>
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => {
          onTabChange(key === "fix" ? "fix" : "check");
        }}
        disabledKeys={disabledTabs}
        className="space-y-3"
      >
        <TabList
          aria-label="CORENET X mode"
          className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1 text-xs font-medium"
        >
          <Tab id="check" className={TAB_CLASS}>
            Check
          </Tab>
          <Tab id="fix" className={TAB_CLASS}>
            <WrenchIcon />
            Fix
          </Tab>
        </TabList>

        <TabPanel id="check" className="motion-tab-panel space-y-3 outline-none">
          {isNotSg ? (
            <>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                This model isn't placed in Singapore, so the CORENET X checks
                don't apply.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {siteHasMapCoordinates ? (
                  "The IfcSite has map coordinates, but not SVY21 ones in Singapore. If the site is in Singapore, re-export the model with SVY21 shared coordinates."
                ) : (
                  <>
                    To place it in Singapore: set{" "}
                    <b className="font-semibold text-slate-700 dark:text-slate-300">Target CRS</b> to
                    3414, then pick the site on the map in Reference point.
                  </>
                )}
              </p>
            </>
          ) : (
            <>
              {rows(true)}
              {/* Every check passes on such a file, so say it here too. */}
              {plan?.ok === false && plan.error.kind === "scale-left-over" && (
                <RefusalNotice
                  error={plan.error}
                  atClick={false}
                  siteIsPlaced
                  onGoToReferencePoint={onGoToReferencePoint}
                  onGoToCheck={() => {
                    onTabChange("check");
                  }}
                />
              )}
              {noticeNode}
            </>
          )}
        </TabPanel>

        <TabPanel id="fix" className="motion-tab-panel space-y-3 outline-none">
          {rows(false)}
          {noticeNode}
          <FixPane
            filename={filename}
            check={check}
            plan={plan}
            isFixed={isFixed}
            clickRefusal={clickRefusal}
            siteHasMapCoordinates={siteHasMapCoordinates}
            onGoToReferencePoint={onGoToReferencePoint}
            onGoToCheck={() => {
              onTabChange("check");
            }}
          />
        </TabPanel>
      </Tabs>
    </Card>
  );
}

function FixPane({
  filename,
  check,
  plan,
  isFixed,
  clickRefusal,
  siteHasMapCoordinates,
  onGoToReferencePoint,
  onGoToCheck,
}: {
  filename: string;
  check: CorenetCheckResult | null;
  plan: PlanOutcome | null;
  isFixed: boolean;
  clickRefusal: SitePlacementFixError | null;
  siteHasMapCoordinates: boolean;
  onGoToReferencePoint: () => void;
  onGoToCheck: () => void;
}) {
  if (isFixed) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
        <CheckMark size={14} className="text-green-700 dark:text-green-400" />
        Nothing to fix. This file is already in the CORENET X form.
      </p>
    );
  }
  if (!plan || !check) {
    return null;
  }
  const advice = clickRefusal
    ? null
    : deriveNoOffsetAdvice(check, plan, siteHasMapCoordinates);
  if (advice === "re-export") {
    return (
      <AmberNotice>
        <p>
          {check.boundaryInSg ? (
            <>
              <b>SITEBOUNDARY already has Singapore E/N</b>, but the IfcSite
              doesn't.
            </>
          ) : (
            <b>
              The IfcSite has map coordinates, but not SVY21 ones in Singapore.
            </b>
          )}
        </p>
        <p>{reexportAdvice()}</p>
      </AmberNotice>
    );
  }
  if (advice === "place-first" && plan.ok) {
    // Zero IfcMapConversion and the site not in SG: nothing to move yet,
    // same way out as a missing IfcMapConversion.
    return (
      <AmberNotice>
        <PlaceFirstSteps
          lead={
            <>
              <b>IfcMapConversion is zero</b>, so there are no E/N to move
              yet.
            </>
          }
          onGoToReferencePoint={onGoToReferencePoint}
          onGoToCheck={onGoToCheck}
        />
      </AmberNotice>
    );
  }
  const refusal = clickRefusal ?? (plan.ok ? null : plan.error);
  if (refusal) {
    return (
      <RefusalNotice
        error={refusal}
        atClick={clickRefusal !== null}
        siteIsPlaced={siteHasMapCoordinates || isSiteInSg(check)}
        onGoToReferencePoint={onGoToReferencePoint}
        onGoToCheck={onGoToCheck}
      />
    );
  }
  if (!plan.ok) {
    return null;
  }
  if (!plan.value.changed) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
        <span className="text-green-700 dark:text-green-400">
          <CheckMark />
        </span>
        Nothing to fix. The IfcSite already carries the SVY21 position.
      </p>
    );
  }
  return (
    <FixPreview filename={filename} plan={plan.value} checks={check.checks} />
  );
}

function RefusalNotice({
  error,
  atClick,
  siteIsPlaced,
  onGoToReferencePoint,
  onGoToCheck,
}: {
  error: SitePlacementFixError;
  atClick: boolean;
  siteIsPlaced: boolean;
  onGoToReferencePoint: () => void;
  onGoToCheck: () => void;
}) {
  let body: ReactNode;
  if (error.kind === "no-map-conversion") {
    body = (
      <PlaceFirstSteps
        lead={
          <>
            <b>
              {error.count
                ? `${String(error.count)} IfcMapConversion${error.count > 1 ? "s" : " without a CRS"}`
                : "No IfcMapConversion"}
            </b>
            {(error.count ?? 0) > 1
              ? ", Fix needs exactly one."
              : ", so there are no E/N to move yet."}
          </>
        }
        onGoToReferencePoint={onGoToReferencePoint}
        onGoToCheck={onGoToCheck}
      />
    );
  } else {
    const text = refusalText(error, siteIsPlaced);
    body = (
      <>
        {atClick && (
          <p>
            <b>Fix stopped. Nothing changed.</b>
          </p>
        )}
        <p>
          <b>{text.lead}</b>
          {text.text}
        </p>
        {text.steps.map((step) => (
          <p key={step}>{step}</p>
        ))}
      </>
    );
  }
  return <AmberNotice>{body}</AmberNotice>;
}

function AmberNotice({ children }: { children: ReactNode }) {
  return (
    <div className="cx-rise rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
      <div className="flex items-start gap-2">
        <WarnIcon className="mt-px flex-none" />
        <div className="space-y-1.5">{children}</div>
      </div>
    </div>
  );
}

/** "Nothing to move yet": place with Reference point, Save, then Fix. */
function PlaceFirstSteps({
  lead,
  onGoToReferencePoint,
  onGoToCheck,
}: {
  lead: ReactNode;
  onGoToReferencePoint: () => void;
  onGoToCheck: () => void;
}) {
  return (
    <>
      <p>{lead}</p>
      <ol className="list-decimal space-y-0.5 pl-[18px]">
        <li>
          Place the model with{" "}
          <AriaButton className={LINK} onPress={onGoToReferencePoint}>
            Reference point
          </AriaButton>{" "}
          and Rotation.
        </li>
        <li>
          In{" "}
          <AriaButton className={LINK} onPress={onGoToCheck}>
            Check
          </AriaButton>
          , press Download georeferenced IFC.
        </li>
        <li>Come back to Fix.</li>
      </ol>
    </>
  );
}

function CorenetBadge({
  check,
  fixState,
  checkFailed,
}: {
  check: CorenetCheckResult | null;
  fixState: FixState;
  checkFailed: boolean;
}) {
  const badge = deriveBadge(check, fixState, checkFailed);
  const base =
    "motion-fade-in inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium";
  switch (badge.kind) {
    case "checking": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400")}>
          <span
            aria-hidden
            className="size-2.5 animate-spin rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-accent-700 dark:border-t-accent-400"
          />
          Checking
        </span>
      );
    }
    case "check-failed": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200")}>
          Check failed
        </span>
      );
    }
    case "reload": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200")}>
          <CrossMark />
          Reload needed
        </span>
      );
    }
    case "na": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300")}>
          Not SG
        </span>
      );
    }
    case "pass": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-200")}>
          <CheckMark />
          Pass
        </span>
      );
    }
    case "failing": {
      return (
        <span key={badge.kind} className={clsx(base, "bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200")}>
          <CrossMark />
          {badge.count} failing
        </span>
      );
    }
  }
}
