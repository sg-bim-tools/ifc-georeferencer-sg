// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { needsVerticalDatumHint, type CrsLookupState } from "#modules/crs";
import { REPO_URL } from "#lib/repo";
import { retryCrsOverride } from "#modules/crs/manifest";
import {
  isRetryableOverrideError,
  type AccuracyStatus,
  type OverrideError,
} from "#modules/crs/types";
import { CheckIcon, ExclamationTriangleIcon } from "@radix-ui/react-icons";
import { useTransition } from "react";
import { Link } from "react-aria-components";
import { Button } from "../../input/button";
import { Card } from "../card";
import { LINK } from "../../ui-classes";
import { ProvenanceBadge, type Provenance } from "../provenance-badge";
import { CrsField } from "./target-crs-card/crs-field";
import { VerticalDatumPicker } from "./target-crs-card/vertical-datum-picker";

interface TargetCrsCardProps {
  epsgCode: string;
  crsState: CrsLookupState;
  onChange: (code: string) => void;
  fromFile: boolean;
  verticalDatum: string | null;
  onVerticalDatumChange: (value: string | null) => void;
  /** Locked after a CORENET X Fix (the badge says so). */
  isLocked?: boolean;
}

export function TargetCrsCard({
  epsgCode,
  crsState,
  onChange,
  fromFile,
  verticalDatum,
  onVerticalDatumChange,
  isLocked,
}: TargetCrsCardProps) {
  const provenance: Provenance = fromFile ? "file" : "default";

  // Vertical datum field is only meaningful when the chosen horizontal CRS
  // is projected-only — for a compound it's already encoded in the Name,
  // for an unresolved/invalid input there's nothing to attach it to. The
  // save-time guard in use-ifc-write.ts mirrors this rule.
  const showVerticalDatum =
    crsState.kind === "ready" && crsState.def.kind === "projected";

  return (
    <Card
      title="Target CRS"
      headerAside={
        <ProvenanceBadge provenance={provenance} isLocked={isLocked} />
      }
      help={
        <>
          <p>
            The Projected CRS to georeference into. Enter an EPSG code (e.g.{" "}
            <code>3414</code> for SVY21 / Singapore TM). The resolved name and
            area of use appear below the input.
          </p>
          <p>
            If the file already has an IfcProjectedCRS, it's used as the
            default; otherwise 3414. For horizontal-only CRSs, a vertical datum
            picker appears so you can pair it with SHD, EGM2008, etc.
          </p>
        </>
      }
    >
      <CrsField initialCode={epsgCode} onCommit={onChange} />

      <LookupDisplay state={crsState} />

      {showVerticalDatum && (
        <VerticalDatumPicker
          initialValue={verticalDatum}
          onCommit={onVerticalDatumChange}
          showMissingHint={needsVerticalDatumHint(crsState.def.code)}
        />
      )}
    </Card>
  );
}

interface LookupDisplayProps {
  state: CrsLookupState;
}

/**
 * Renders the resolved CRS name/area (or a loading/error placeholder)
 * directly off the state Workspace already computed.
 */
function LookupDisplay({ state }: LookupDisplayProps) {
  if (state.kind === "invalid-code") {
    return <p className="text-xs text-slate-400 dark:text-slate-500">Enter an EPSG code.</p>;
  }

  if (state.kind === "resolving") {
    if (state.phase === "grid") {
      return (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Loading precision grid for EPSG:{state.code}… The model can't be
          placed accurately on the map until this finishes.
        </p>
      );
    }
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">Looking up EPSG:{state.code}…</p>
    );
  }

  if (state.kind === "error") {
    if (state.errorKind === "not-found") {
      return <CrsNotFound code={state.code} />;
    }
    return (
      <p className="text-xs text-red-700 dark:text-red-300">
        EPSG:{state.code} — {state.errorKind.replaceAll("-", " ")}
      </p>
    );
  }

  const { def } = state;

  return (
    <div className="space-y-1 border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2 text-xs">
      <div className="font-medium text-slate-900 dark:text-slate-100">{def.name}</div>

      {def.areaOfUse && <div className="text-slate-600 dark:text-slate-400">{def.areaOfUse}</div>}

      <AccuracyBadge def={def} />
    </div>
  );
}

interface CrsNotFoundProps {
  code: number;
}

/**
 * "not-found" gets its own rendering: a valid EPSG code that isn't in the
 * bundled index is more likely a gap in our manifest than a user typo, so
 * offer a prefilled GitHub issue to request it.
 */
function CrsNotFound({ code }: CrsNotFoundProps) {
  return (
    <div className="space-y-1 text-xs">
      <p className="text-red-700 dark:text-red-300">
        EPSG:{code} isn't in the bundled CRS index.
      </p>
      <p className="text-slate-600 dark:text-slate-400">
        Believe it's missing?{" "}
        <Link
          href={missingCrsIssueUrl(code)}
          target="_blank"
          rel="noreferrer"
          className={LINK}
        >
          Open a GitHub issue
        </Link>
        .
      </p>
    </div>
  );
}

function missingCrsIssueUrl(code: number): string {
  const params = new URLSearchParams({
    title: `CRS addition: EPSG:${code}`,
    body: [
      `Please add support for EPSG:${code} (https://epsg.io/${code}).`,
      "",
      "**Where is this CRS used?** (country/region, typical projects)",
      "",
    ].join("\n"),
  });
  return `${REPO_URL}/issues/new?${params.toString()}`;
}

interface AccuracyBadgeProps {
  def: { code: number; accuracy: AccuracyStatus };
}

/**
 * Per-CRS accuracy strip rendered under the name/area in the CRS card.
 * The single source of truth users consult when something else (Save
 * button, anchor picker, search) is disabled — so disabled-elsewhere
 * tooltips can point back here. See docs/crs-datum-grids.md.
 */
function AccuracyBadge({ def }: AccuracyBadgeProps) {
  const { accuracy } = def;
  if (accuracy.kind === "trusted-default") {
    // No badge — clean. The default proj4 string is exact for this CRS.
    return null;
  }
  if (accuracy.kind === "trusted-override") {
    return (
      <div className="flex items-center gap-1 text-green-700 dark:text-green-400">
        <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
        {accuracy.note}
      </div>
    );
  }
  return <DegradedOverrideBadge code={def.code} accuracy={accuracy} />;
}

interface DegradedOverrideBadgeProps {
  code: number;
  accuracy: Extract<AccuracyStatus, { kind: "degraded-override-failed" }>;
}

function DegradedOverrideBadge({ code, accuracy }: DegradedOverrideBadgeProps) {
  const retryable = isRetryableOverrideError(accuracy.reason);
  const [isRetrying, startRetryTransition] = useTransition();
  const label = isRetrying
    ? "Retrying…"
    : (retryable
      ? "Retry grid load"
      : "Cannot retry — file an issue");
  return (
    <div className="space-y-1 border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 p-2 text-red-800 dark:text-red-200">
      <div className="flex items-center gap-1">
        <ExclamationTriangleIcon aria-hidden="true" className="size-3 shrink-0" />
        {accuracy.note}
      </div>
      <div className="text-[11px] text-red-700 dark:text-red-300">
        {humanReadableOverrideError(accuracy.reason)}
      </div>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => {
          startRetryTransition(async () => {
            await retryCrsOverride(code);
          });
        }}
        isDisabled={!retryable || isRetrying}
      >
        {label}
      </Button>
    </div>
  );
}

function humanReadableOverrideError(reason: OverrideError): string {
  switch (reason.kind) {
    case "grid-fetch-network": {
      return "Network error fetching the precision grid. Check your connection.";
    }
    case "grid-fetch-not-found": {
      return `Grid file not found on cdn.proj.org (HTTP ${reason.status}). The URL may have moved.`;
    }
    case "grid-import-failed": {
      return "Couldn't load the GeoTIFF parser chunk.";
    }
    case "grid-parse-failed": {
      return "Grid file appears to be corrupted or in an unexpected format.";
    }
  }
}
