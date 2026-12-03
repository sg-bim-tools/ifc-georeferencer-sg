import clsx from "clsx";
import type { ReactNode } from "react";
import { describeGpr } from "#lib/lot-match";
import type { LotMatch } from "#lib/lots-types";
import type {
  LotCardView,
  LotDataDates,
} from "../../workspace/use-lot-check";
import { Button } from "../../input/button";
import { LINK, SECTION_LABEL } from "../../ui-classes";
import { Card } from "../card";
import { ReloadIcon, WarnIcon } from "./corenet-card/icons";

const LICENCE_URL = "https://data.gov.sg/open-data-licence";
const URA_MASTER_PLAN_URL = "https://www.ura.gov.sg/land-planning/master-plan/";
const NUMERIC = /^\d+(?:\.\d+)?$/;

type Result = Extract<LotCardView, { match: LotMatch }>;
type Lot = LotMatch["lots"][number];
type Zone = LotMatch["zones"][number];

interface SiteLotCardProps {
  view: LotCardView;
  onRetry: () => void;
}

/**
 * Site & lot card, under CORENET X: the SLA lot(s) under the site, how far
 * the SITEBOUNDARY is from the lot line, and the URA Master Plan land use.
 * Information only: never blocks Save/Fix, never changes the file. Pure
 * props; the data and matching live in `use-lot-check.ts`.
 */
export function SiteLotCard({ view, onRetry }: SiteLotCardProps) {
  return (
    <Card
      title="Site & lot"
      headerAside={<LotBadge state={view.state} />}
      help={
        <>
          <p>
            Compares the model's <b>SITEBOUNDARY</b> with the SLA land lot
            under it, and shows the URA Master Plan land use there.
          </p>
          <p>
            Information only: not a CORENET X rule. It never changes the file
            or blocks Save.
          </p>
          <p>
            <b>Matches</b>: biggest gap up to 0.10 m. <b>Close</b>: up to 1.00
            m. A lot counts as a site lot when the site covers at least half of
            it.
          </p>
          <p>
            Max GPR is the most the Master Plan allows; the actual plot ratio
            may be lower.
          </p>
        </>
      }
    >
      <div key={view.state} className="motion-fade-in flex flex-col gap-3">
        <Body view={view} onRetry={onRetry} />
      </div>
    </Card>
  );
}

function Body({ view, onRetry }: SiteLotCardProps) {
  switch (view.state) {
    case "not-placed": {
      return (
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Place the model in SVY21 to compare.
        </p>
      );
    }
    case "loading": {
      return <LoadingSkeleton />;
    }
    case "unavailable": {
      return (
        <div
          role="alert"
          className="cx-rise rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <WarnIcon className="mt-px flex-none" />
            <div className="space-y-1.5">
              <p>
                <b>Lot data didn't load.</b> Check your connection, then try
                again.
              </p>
              <Button size="sm" variant="secondary" onPress={onRetry}>
                <ReloadIcon />
                Try again
              </Button>
            </div>
          </div>
        </div>
      );
    }
    case "no-siteboundary": {
      return (
        <>
          <p className="text-sm text-slate-700 dark:text-slate-300">
            No SITEBOUNDARY to compare.
          </p>
          <UnderOutlinePlate view={view} />
          <LandUse zones={view.match.zones} />
          <Footer dates={view.dates} />
        </>
      );
    }
    default: {
      return (
        <>
          <LotPlate lots={view.match.lots} />
          <GapBlock view={view} />
          <LandUse zones={view.match.zones} />
          <Footer dates={view.dates} />
        </>
      );
    }
  }
}

// ------------------------------------------------------------- formatting

const formatGap = (m: number) => {
  if (m < 1) {
    return `${m.toFixed(3)} m`;
  }
  return m < 100 ? `${m.toFixed(2)} m` : `${Math.round(m)} m`;
};
const formatArea = (m2: number) => `${Math.round(m2).toLocaleString("en-SG")} m²`;
const formatShare = (pct: number) =>
  `${pct >= 99.95 ? "100" : pct.toFixed(1)} %`;
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Singapore",
  });
/** Log scale: 1 mm → 0 %, 0.10 m → 50 %, 1.00 m → 75 %, 10 m → 100 %. */
const gaugePosition = (m: number) =>
  Math.max(0, Math.min(100, (Math.log10(Math.max(m, 0.001)) + 3) * 25));

// ------------------------------------------------------------------ badge

function LotBadge({ state }: { state: LotCardView["state"] }) {
  const base =
    "motion-fade-in inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium";
  const green = "bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-200";
  const amber = "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200";
  const neutral = "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
  const badges: Record<LotCardView["state"], [string, ReactNode, string]> = {
    matches: [green, <Dot key="i" />, "Matches"],
    close: [amber, <HalfDot key="i" />, "Close"],
    differs: [amber, <WarnIcon key="i" size={12} />, "Doesn't match"],
    "no-lot": [amber, <WarnIcon key="i" size={12} />, "Not on a lot"],
    "no-siteboundary": [neutral, <Dash key="i" />, "Not compared"],
    "not-placed": [neutral, null, "Not placed"],
    unavailable: [neutral, null, "No data"],
    loading: [
      "bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400",
      <span
        key="i"
        aria-hidden
        className="size-2.5 animate-spin rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-accent-700 dark:border-t-accent-400"
      />,
      "Checking",
    ],
  };
  const [colours, icon, text] = badges[state];
  return (
    <span key={state} className={clsx(base, colours)}>
      {icon}
      {text}
    </span>
  );
}

// ------------------------------------------------------------------ plate

const PLATE =
  "flex flex-col gap-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3 py-2";
const LOT_NUMBER =
  "font-mono text-base font-semibold text-slate-900 dark:text-slate-100";
const SHARE = "font-mono text-xs text-slate-500 dark:text-slate-400";

function LotPlate({ lots }: { lots: Array<Lot> }) {
  const site = lots.filter((l) => l.role === "site");
  const touches = lots.filter((l) => l.role === "touches");
  const several = site.length > 1;
  return (
    <div className={PLATE}>
      <span className={SECTION_LABEL}>{several ? "Site lots" : "Site lot"}</span>
      {site.length === 0 ? (
        <p className="text-sm text-slate-700 dark:text-slate-300">
          No lot holds half the site.
        </p>
      ) : (
        site.map((l) => (
          <div key={l.lotKey} className="flex items-baseline justify-between gap-2">
            <span className={LOT_NUMBER}>{l.lotKey}</span>
            {several && (
              <span className={SHARE}>{formatShare(l.siteSharePct)} of site</span>
            )}
          </div>
        ))
      )}
      {touches.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-0.5 border-t border-dashed border-slate-200 dark:border-slate-700 pt-1.5">
          <span className={SECTION_LABEL}>
            {site.length > 0 ? "Also touches" : "Touches"}
          </span>
          {touches.map((l) => (
            <div
              key={l.lotKey}
              className="flex items-baseline justify-between gap-2 text-[13px]"
            >
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {l.lotKey}
              </span>
              <span className={SHARE}>{formatShare(l.siteSharePct)} of site</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function UnderOutlinePlate({ view }: { view: Result }) {
  return (
    <div className={PLATE}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={SECTION_LABEL}>Under the building outline</span>
        <span className={SHARE}>{formatArea(view.siteAreaM2)}</span>
      </div>
      {view.match.lots.map((l, index) => (
        <div key={l.lotKey} className="flex items-baseline justify-between gap-2">
          <span
            className={
              index === 0
                ? LOT_NUMBER
                : "font-mono text-[13px] text-slate-700 dark:text-slate-300"
            }
          >
            {l.lotKey}
          </span>
          <span className={SHARE}>{formatShare(l.siteSharePct)}</span>
        </div>
      ))}
    </div>
  );
}

// -------------------------------------------------------------------- gap

const STRONG = "font-semibold text-slate-900 dark:text-slate-100";
const HINT = "text-xs text-slate-600 dark:text-slate-400";

function GapBlock({ view }: { view: Result }) {
  const { maxGapM } = view.match;
  if (maxGapM === null) {
    return (
      <p className={HINT}>
        Check the model's placement in <b className={STRONG}>Reference point</b>
        .
      </p>
    );
  }
  const gap = formatGap(maxGapM);
  const severalLots = view.match.lots.filter((l) => l.role === "site").length > 1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-slate-600 dark:text-slate-400">Biggest gap</span>
        <span
          className={clsx(
            "font-mono text-[13px] transition-colors duration-200",
            view.state === "matches"
              ? "text-slate-900 dark:text-slate-100"
              : "font-semibold text-amber-700 dark:text-amber-400",
          )}
        >
          {gap}
        </span>
      </div>
      <Gauge gapM={maxGapM} label={gap} />
      <p className="text-xs text-slate-500 dark:text-slate-400">
        SITEBOUNDARY {formatArea(view.siteAreaM2)} · {severalLots ? "lots" : "lot"}{" "}
        {formatArea(view.lotAreaM2)}
      </p>
      {view.state === "differs" && (
        <p className={HINT}>
          Check the model's placement in{" "}
          <b className={STRONG}>Reference point</b>, or that the SITEBOUNDARY
          follows the lot line.
        </p>
      )}
      {view.siteboundaryCount > 1 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <WarnIcon size={12} className="mt-0.5 flex-none" />
          <span>
            {view.siteboundaryCount} SITEBOUNDARY elements, largest compared.
          </span>
        </p>
      )}
    </div>
  );
}

function Gauge({ gapM, label }: { gapM: number; label: string }) {
  return (
    <div>
      <div
        role="img"
        aria-label={`Biggest gap ${label}. Matches up to 0.10 m, close up to 1.00 m.`}
        className="relative mx-0.5 h-[18px]"
      >
        <div className="absolute inset-x-0 top-1.5 grid h-1.5 grid-cols-[50fr_25fr_25fr] gap-0.5">
          <i className="rounded-full bg-green-200 dark:bg-green-400/35" />
          <i className="rounded-full bg-amber-200 dark:bg-amber-400/28" />
          <i className="rounded-full bg-amber-300 dark:bg-amber-400/50" />
        </div>
        <span
          className="absolute top-0.5 -ml-[1.5px] h-3.5 w-[3px] rounded-full bg-slate-900 dark:bg-slate-100 shadow-[0_0_0_2px_var(--color-white)] dark:shadow-[0_0_0_2px_var(--color-slate-900)] transition-[left] duration-300 ease-out"
          style={{ left: `${gaugePosition(gapM)}%` }}
        >
          {gapM > 10 && (
            <span className="absolute left-[5px] top-[3px] border-y-4 border-l-[5px] border-y-transparent border-l-slate-900 dark:border-l-slate-100" />
          )}
        </span>
      </div>
      <div
        aria-hidden
        className="relative mx-0.5 h-3.5 font-mono text-[11px] leading-[14px] text-slate-500 dark:text-slate-400"
      >
        <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">0.10</span>
        <span className="absolute left-3/4 -translate-x-1/2 whitespace-nowrap">1.00 m</span>
      </div>
    </div>
  );
}

// --------------------------------------------------------------- land use

const isCode = (gpr: string | null): gpr is string =>
  gpr !== null && gpr.trim() !== "" && !NUMERIC.test(gpr.trim());

function GprValue({ gpr }: { gpr: string | null }) {
  if (gpr === null || gpr.trim() === "") {
    return <span className="font-mono">—</span>;
  }
  return (
    <span className={clsx("font-mono", isCode(gpr) && "font-semibold")}>{gpr}</span>
  );
}

function Meaning({ zone }: { zone: Zone }) {
  const { meaning } = describeGpr(zone.gpr, zone.luDesc);
  const code = isCode(zone.gpr) ? (
    <>
      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
        {zone.gpr}
      </span>
      :{" "}
    </>
  ) : null;
  if (meaning) {
    return (
      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
        {code}
        {meaning}.
      </p>
    );
  }
  if (!code) {
    return null;
  }
  return (
    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
      {code}see{" "}
      <a
        className={LINK}
        href={URA_MASTER_PLAN_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        URA Master Plan
      </a>
    </p>
  );
}

function LandUse({ zones }: { zones: Array<Zone> }) {
  if (zones.length === 0) {
    return null;
  }
  const [only] = zones;
  if (zones.length === 1 && only) {
    return (
      <div className="flex flex-col gap-1 border-t border-slate-100 dark:border-slate-800 pt-2.5">
        <dl className="flex flex-col gap-1 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Land use</dt>
            <dd className="text-right text-slate-900 dark:text-slate-100">{only.luDesc}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Max GPR</dt>
            <dd className="text-right text-[13px] text-slate-900 dark:text-slate-100">
              <GprValue gpr={only.gpr} />
            </dd>
          </div>
        </dl>
        <Meaning zone={only} />
      </div>
    );
  }
  // One meaning line per distinct code (or the one road rule).
  const meanings = new Map<string, Zone>();
  for (const zone of zones) {
    const key = isCode(zone.gpr) ? zone.gpr : (describeGpr(zone.gpr, zone.luDesc).meaning ?? "");
    if (key !== "" && !meanings.has(key)) {
      meanings.set(key, zone);
    }
  }
  return (
    <div className="flex flex-col gap-1 border-t border-slate-100 dark:border-slate-800 pt-2.5">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={`${SECTION_LABEL} pb-0.5 text-left`}>Land use</th>
            <th className={`${SECTION_LABEL} pb-0.5 text-right`}>Max GPR</th>
            <th className={`${SECTION_LABEL} pb-0.5 text-right`}>Site</th>
          </tr>
        </thead>
        <tbody>
          {zones.map((zone) => (
            <tr key={`${zone.luDesc}|${zone.gpr ?? ""}|${zone.luText ?? ""}`}>
              <td className="py-0.5 align-baseline text-sm text-slate-700 dark:text-slate-300">
                {zone.luDesc}
              </td>
              <td className="py-0.5 text-right align-baseline text-slate-900 dark:text-slate-100">
                <GprValue gpr={zone.gpr} />
              </td>
              <td className="py-0.5 text-right align-baseline font-mono text-xs text-slate-500 dark:text-slate-400">
                {formatShare(zone.siteSharePct)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {[...meanings.entries()].map(([key, zone]) => (
        <Meaning key={key} zone={zone} />
      ))}
    </div>
  );
}

// ----------------------------------------------------------------- footer

function Footer({ dates }: { dates: LotDataDates }) {
  return (
    <footer className="flex flex-col gap-1 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] leading-[15px] text-slate-500 dark:text-slate-400">
      <p className="flex items-start gap-1.5 text-slate-600 dark:text-slate-400">
        <InfoIcon />
        <span>Indicative, not a survey or planning advice.</span>
      </p>
      <p>
        Data: SLA lots {formatDate(dates.lotsUpdated)} · URA land use{" "}
        {formatDate(dates.landuseUpdated)}
      </p>
      <p>
        Contains information from SLA Cadastral Land Parcel and URA Master Plan
        2025 Land Use (amendments) accessed on {formatDate(dates.accessed)} from
        data.gov.sg, made available under the{" "}
        <a
          className={LINK}
          href={LICENCE_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Singapore Open Data Licence v1.0
        </a>
      </p>
    </footer>
  );
}

// ---------------------------------------------------------------- loading

function LoadingSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <div className={PLATE}>
        <span className="cx-skel my-0.5 h-2.5 w-14" />
        <span className="cx-skel h-4 w-32" />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between">
          <span className="cx-skel w-24" />
          <span className="cx-skel w-16" />
        </div>
        <span className="cx-skel mx-0.5 h-1.5" />
      </div>
      <div className="flex flex-col gap-1 border-t border-slate-100 dark:border-slate-800 pt-2.5">
        <div className="flex justify-between">
          <span className="cx-skel w-16" />
          <span className="cx-skel w-24" />
        </div>
        <div className="flex justify-between">
          <span className="cx-skel w-16" />
          <span className="cx-skel w-8" />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ icons

function Dot() {
  return (
    <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden>
      <circle cx="4" cy="4" r="3.5" fill="currentColor" />
    </svg>
  );
}

function HalfDot() {
  return (
    <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden>
      <circle cx="4" cy="4" r="3.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4 .5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
    </svg>
  );
}

function Dash() {
  return (
    <svg width={10} height={10} viewBox="0 0 15 15" aria-hidden>
      <path d="M3 7.5h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 15 15" fill="none" aria-hidden className="mt-px flex-none">
      <circle cx="7.5" cy="7.5" r="6.3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7.5 6.8v4M7.5 4.4v.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
