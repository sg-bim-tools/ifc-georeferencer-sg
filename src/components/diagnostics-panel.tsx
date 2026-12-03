// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { TriangleDownIcon } from "@radix-ui/react-icons";
import { useState, useSyncExternalStore } from "react";
import {
  Button as AriaButton,
  Disclosure,
  DisclosurePanel,
  Heading,
} from "react-aria-components";
import {
  clearLog,
  getLogEntries,
  subscribeLog,
  type LogEntry,
} from "../lib/log";
import { UPSTREAM_URL } from "#lib/repo";
import { Button } from "./input/button";
import { LINK } from "./ui-classes";

const style = { gridArea: "diagnostics" };

const LEVEL_CLASSES: Record<LogEntry["level"], string> = {
  info: "text-slate-700 dark:text-slate-300",
  warn: "text-amber-700 dark:text-amber-300",
  error: "text-red-700 dark:text-red-300",
};

export function DiagnosticsPanel() {
  const entries = useSyncExternalStore(subscribeLog, getLogEntries);
  // Only lines logged after the panel was opened fade in; opening it does
  // not replay a fade on the whole (possibly long) log.
  const [openedAt, setOpenedAt] = useState(() => Date.now());

  return (
    <Disclosure
      onExpandedChange={(isExpanded) => {
        if (isExpanded) {
          setOpenedAt(Date.now());
        }
      }}
      style={style}
      className="border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
    >
      <Heading className="m-0">
        <AriaButton
          slot="trigger"
          className="flex w-full items-center justify-between px-3 py-1.5 text-left font-medium text-slate-700 dark:text-slate-300 outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800 data-focus-visible:ring-2 data-focus-visible:ring-inset data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 group"
        >
          <span>Diagnostics ({entries.length})</span>
          <span
            aria-hidden
            className="text-slate-400 dark:text-slate-500 group-aria-expanded:rotate-180 transition-transform"
          >
            <TriangleDownIcon />
          </span>
        </AriaButton>
      </Heading>

      <DisclosurePanel className="motion-disclosure-fade">
        <div className="flex items-center justify-between px-3 py-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Newest at the bottom</span>

          <Button
            variant="ghost"
            size="sm"
            onPress={clearLog}
            isDisabled={entries.length === 0}
          >
            Clear
          </Button>
        </div>

        <ol
          role="log"
          aria-live="polite"
          aria-label="IFC operation log"
          className="max-h-48 overflow-auto border-t border-slate-200 dark:border-slate-700 px-3 py-1 font-mono leading-tight"
        >
          {entries.length === 0 ? (
            <li className="text-slate-400 dark:text-slate-500">
              No entries yet.
            </li>
          ) : (
            entries.map((entry) => (
              <LogRow
                key={entry.id}
                entry={entry}
                isNew={entry.timestamp > openedAt}
              />
            ))
          )}
        </ol>

        <div className="flex items-center justify-end gap-1 border-t border-slate-200 dark:border-slate-700 px-3 py-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Based on</span>
          <a
            className={LINK}
            href={UPSTREAM_URL}
            target="_blank"
            rel="noreferrer"
          >
            IFC Georeferencer
          </a>
          <span>by</span>
          <a
            className={LINK}
            href="https://bedrock.engineer"
            target="_blank"
            rel="noreferrer"
          >
            Bedrock.engineer
          </a>
          <span>for</span>
          <a
            className={LINK}
            href="https://www.buildingsmart.nl/"
            target="_blank"
            rel="noreferrer"
          >
            buildingSMART NL
          </a>
        </div>
      </DisclosurePanel>
    </Disclosure>
  );
}

interface LogRowProps {
  entry: LogEntry;
  isNew: boolean;
}

function LogRow({ entry, isNew }: LogRowProps) {
  const time = new Date(entry.timestamp).toLocaleTimeString([], {
    hour12: false,
  });

  return (
    <li
      className={`${isNew ? "motion-fade-in " : ""}${LEVEL_CLASSES[entry.level]}`}
    >
      <span className="text-slate-400 dark:text-slate-500">{time}</span>{" "}
      <span className="text-slate-400 dark:text-slate-500">
        [{entry.source}]
      </span>{" "}
      {entry.message}
    </li>
  );
}
