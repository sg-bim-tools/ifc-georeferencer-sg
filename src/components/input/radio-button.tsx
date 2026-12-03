// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { ReactNode } from "react";
import { Radio, type RadioProps } from "react-aria-components";

const BASE =
  "group cursor-pointer outline-none data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-disabled:cursor-not-allowed data-disabled:opacity-50";

const INDICATOR =
  "flex size-3 shrink-0 items-center justify-center rounded-full border border-slate-400 dark:border-slate-500 transition-colors duration-150 group-data-hovered:border-slate-600 dark:group-data-hovered:border-slate-400 group-data-selected:border-accent-700 dark:group-data-selected:border-accent-400";

interface RadioButtonProps extends Omit<RadioProps, "children" | "className"> {
  /** Outer container classes — layout, spacing, and selected-state chrome. */
  className?: string;
  /** Extra classes on the indicator dot (e.g. `mt-0.5` for baseline alignment). */
  indicatorClassName?: string;
  children: ReactNode;
}

export function RadioButton({
  className,
  indicatorClassName,
  children,
  ...rest
}: RadioButtonProps) {
  return (
    <Radio {...rest} className={className ? `${BASE} ${className}` : BASE}>
      <span
        className={
          indicatorClassName ? `${INDICATOR} ${indicatorClassName}` : INDICATOR
        }
      >
        <span className="size-1.5 scale-0 rounded-full bg-accent-700 dark:bg-accent-400 transition-transform duration-150 ease-out group-data-selected:scale-100" />
      </span>
      {children}
    </Radio>
  );
}
