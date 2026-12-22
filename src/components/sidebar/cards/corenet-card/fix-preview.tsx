import type { CorenetCheck, CorenetFixPlan } from "#modules/ifc/worker";
import { predictChecksAfterFix } from "#state/corenet-panel";
import { CHECK_LABELS } from "./copy";
import { SECTION_LABEL } from "../../../ui-classes";
import { CheckMark, CrossMark } from "./icons";

interface FixPreviewProps {
  filename: string;
  plan: CorenetFixPlan;
  checks: ReadonlyArray<CorenetCheck>;
}

const metres = (value: number) => value.toFixed(3);
/** Degrees with 2 decimals, never "-0.00". */
const degrees = (value: number) =>
  `${(Math.abs(value) < 0.005 ? 0 : value).toFixed(2)}°`;

/**
 * The amber "What will change" table: what the file says now, what it will
 * say after Fix (numbers from the worker's dry run), and the predicted
 * check result.
 */
export function FixPreview({ filename, plan, checks }: FixPreviewProps) {
  const { site } = plan;
  // The IfcSite already holds the position: Fix only names the CRS.
  const movesNothing = plan.rootPlacementsMoved === 0;
  const stillFailing = predictChecksAfterFix(checks, plan).filter(
    (check) => !check.pass,
  );
  const firstFailing = stillFailing[0];
  const rows: Array<[string, string, string]> = site
    ? [
        [
          "IfcSite E",
          metres(site.now.easting),
          `${metres(site.after.easting)} m`,
        ],
        [
          "IfcSite N",
          metres(site.now.northing),
          `${metres(site.after.northing)} m`,
        ],
        [
          "IfcSite height",
          metres(site.now.height),
          `${metres(site.after.height)} m`,
        ],
        [
          "IfcSite rotation",
          degrees(site.now.rotation),
          degrees(site.after.rotation),
        ],
      ]
    : [];

  return (
    <>
      <div className="cx-rise flex flex-col gap-2 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
        <p className="font-semibold">What will change</p>
        <div className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-3 gap-y-[3px]">
          <span />
          <span className={SECTION_LABEL}>
            Now
          </span>
          <span className={`text-right ${SECTION_LABEL}`}>
            After
          </span>
          {rows.map(([label, now, after]) => (
            <Row key={label} label={label} now={now} after={after} />
          ))}
          <span>{movesNothing ? "CRS" : "TrueNorth"}</span>
          <span className="col-span-2 text-right">
            {movesNothing
              ? "named EPSG:3414"
              : `turns ${degrees(plan.rotation)} with it`}
          </span>
          <span>IfcMapConversion</span>
          <span className="col-span-2 text-right">
            {movesNothing ? "zero offsets" : "offsets → 0, keeps EPSG:3414"}
          </span>
        </div>
        <p>
          <b>Nothing moves</b> in the real world.
        </p>
        <p>
          Downloads <b className="font-mono font-medium">corenetx-{filename}</b>
          . {filename} stays as it is.
        </p>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
        {firstFailing ? (
          <>
            <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-red-600 text-white">
              <CrossMark />
            </span>
            After: {checks.length - stillFailing.length} of {checks.length}{" "}
            pass.{" "}
            <b className="font-semibold text-slate-900 dark:text-slate-100">
              {CHECK_LABELS[firstFailing.id]}
            </b>{" "}
            still fails.
          </>
        ) : (
          <>
            <span className="text-green-700 dark:text-green-400">
              <CheckMark />
            </span>
            After:{" "}
            <b className="font-semibold text-slate-900 dark:text-slate-100">all 4 checks pass</b>
          </>
        )}
      </p>
    </>
  );
}

function Row({
  label,
  now,
  after,
}: {
  label: string;
  now: string;
  after: string;
}) {
  return (
    <>
      <span>{label}</span>
      <span className="font-mono tabular-nums text-amber-800 dark:text-amber-200 opacity-80">
        {now}
      </span>
      <span className="text-right font-mono font-medium tabular-nums">
        {after}
      </span>
    </>
  );
}
