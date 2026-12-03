// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
/**
 * Provenance tag for a field or a whole card, per georef-ui-flow.md:
 *   - file       value came from the loaded IFC file as-is
 *   - derived    computed from file contents (lat/lon → E/N, TrueNorth → rotation)
 *   - map        set by map click or address search
 *   - manual     user edited directly
 *   - survey     produced by the Helmert solver from surveyed points
 *   - default    nothing set — showing a sensible placeholder
 */

export { type Provenance } from "#state/workspace";
import type { Provenance } from "#state/workspace";
import { LockIcon } from "./cards/corenet-card/icons";

const STYLES: Record<Provenance, string> = {
  file: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
  derived: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",
  map: "bg-accent-50 dark:bg-accent-950/40 text-accent-800 dark:text-accent-300",
  manual: "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200",
  survey: "bg-violet-100 dark:bg-violet-900/40 text-violet-800 dark:text-violet-200",
  default: "bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400",
};

const LABELS: Record<Provenance, string> = {
  file: "from file",
  derived: "derived",
  map: "from map",
  manual: "manual",
  survey: "survey fit",
  default: "default",
};

interface ProvenanceBadgeProps {
  provenance: Provenance;
  /** After a CORENET X Fix the card is locked: show that instead. */
  isLocked?: boolean;
}

export function ProvenanceBadge({
  provenance,
  isLocked,
}: ProvenanceBadgeProps) {
  if (isLocked) {
    return (
      <span
        style={{ textBoxTrim: "trim-both" }}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${STYLES.file}`}
      >
        <LockIcon />
        locked
      </span>
    );
  }
  return (
    <span
      style={{ textBoxTrim: "trim-both" }}
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[provenance]}`}
    >
      {LABELS[provenance]}
    </span>
  );
}
