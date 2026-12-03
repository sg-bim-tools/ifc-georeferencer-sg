// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { ReactNode } from "react";

interface RowProps {
  label: string;
  value: ReactNode;
  /**
   * Allow the value to wrap across lines instead of truncating with an
   * ellipsis. Default false — most rows hold short values (coords, EPSG
   * codes, unit names) and a clean single-line layout is preferable.
   * Opt in for free-form text like `Description`.
   */
  wrap?: boolean;
}

export function Row({ label, value, wrap = false }: RowProps) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-slate-600 dark:text-slate-400">{label}</dt>

      <dd
        className={`font-mono tabular-nums text-slate-900 dark:text-slate-100 ${wrap ? "wrap-break-word text-right" : "truncate"}`}
      >
        {value}
      </dd>
    </div>
  );
}
