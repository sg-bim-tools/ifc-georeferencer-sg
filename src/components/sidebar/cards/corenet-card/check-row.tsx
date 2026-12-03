import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import type { CorenetCheck } from "#modules/ifc/worker";
import { CHECK_LABELS } from "./copy";
import { CheckMark, CrossMark } from "./icons";

interface CheckRowProps {
  check: CorenetCheck;
  /** Shown under a failing row (Check tab only). */
  nextStep: ReactNode | null;
  /** Position in the pop-in sequence when the row just flipped to pass. */
  flipIndex: number | null;
}

/** One CORENET X rule: mark, label, value as the worker returns it, next step. */
export function CheckRow({ check, nextStep, flipIndex }: CheckRowProps) {
  // site-in-sg's value is a sentence (`IfcSite E … m, N … m`): own line.
  const isLong = check.id === "site-in-sg";
  const flip = flipIndex !== null;
  const delay: CSSProperties | undefined = flip
    ? { animationDelay: `${flipIndex * 90}ms` }
    : undefined;

  return (
    <li
      style={delay}
      className={clsx(
        "grid grid-cols-[20px_1fr_auto] items-baseline gap-x-2 border-t border-slate-100 dark:border-slate-800 py-1.5 text-sm first:border-t-0 first:pt-0",
        flip && "cx-flash",
      )}
    >
      <span
        style={delay}
        className={clsx(
          "flex size-4 items-center justify-center self-center rounded-full",
          check.pass ? "text-green-700 dark:text-green-400" : "bg-red-600 text-white",
          flip && "cx-pop",
        )}
      >
        {check.pass ? <CheckMark /> : <CrossMark />}
        <span className="sr-only">{check.pass ? "Pass" : "Fail"}</span>
      </span>
      <span className="text-slate-700 dark:text-slate-300">{CHECK_LABELS[check.id]}</span>
      <span
        className={clsx(
          "font-mono tabular-nums",
          isLong
            ? "col-span-2 col-start-2 text-left text-xs leading-5"
            : "whitespace-nowrap text-right text-[13px] leading-5",
          isLong && check.pass ? "text-slate-600 dark:text-slate-400" : "text-slate-900 dark:text-slate-100",
        )}
      >
        {check.value}
      </span>
      {nextStep != null && (
        <p className="col-span-2 col-start-2 mt-1 text-xs text-slate-600 dark:text-slate-400">
          {nextStep}
        </p>
      )}
    </li>
  );
}

/** Placeholder rows while the check runs. */
export function CheckRowsSkeleton() {
  return (
    <ul aria-busy="true" className="flex flex-col">
      {[70, 55, 60, 80].map((width) => (
        <li
          key={width}
          className="grid grid-cols-[20px_1fr_auto] items-baseline gap-x-2 border-t border-slate-100 dark:border-slate-800 py-1.5 text-sm first:border-t-0 first:pt-0"
        >
          <span className="flex size-4 items-center justify-center self-center">
            <span className="cx-skel size-3.5 rounded-full" />
          </span>
          <span className="cx-skel" style={{ width: `${width}%` }} />
          <span className="cx-skel w-16" />
        </li>
      ))}
    </ul>
  );
}
