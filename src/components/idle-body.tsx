// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import {
  CrossCircledIcon,
  FileIcon,
  InfoCircledIcon,
  LockClosedIcon,
  UploadIcon,
} from "@radix-ui/react-icons";
import clsx from "clsx";
import { useEffect, useEffectEvent, useState } from "react";
import { FileTrigger, ProgressBar } from "react-aria-components";
import type { Stage } from "../app";
import { pickIfcFile } from "../lib/pick-ifc-file";
import { Button } from "./input/button";
import { CHECK_LABELS } from "./sidebar/cards/corenet-card/copy";
import { SECTION_LABEL } from "./ui-classes";
import "./idle-body.css";

const idleBodyStyle = { gridColumn: "sidebar / map" };

const TILE =
  "flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-50 dark:bg-accent-950/60 text-accent-700 dark:text-accent-400";
const ROW =
  "grid grid-cols-[20px_1fr_auto] items-center gap-x-2 border-t border-slate-100 dark:border-slate-800 py-1.5 text-sm text-slate-700 dark:text-slate-300 first:border-t-0";
const BOLD = "font-semibold text-slate-700 dark:text-slate-300";

export interface IdleBodyProps {
  stage: Exclude<Stage, { kind: "loaded" }>;
  onFile: (file: File) => void;
  onError: (message: string) => void;
}

export function IdleBody({ stage, onFile, onError }: IdleBodyProps) {
  const isLoading = stage.kind === "loading";
  const open = (files: Array<File>) => {
    const picked = pickIfcFile(files);
    if (picked.kind === "file") {
      onFile(picked.file);
    } else {
      onError(picked.message);
    }
  };
  const isDragOver = useWindowFileDrop(isLoading, open);

  return (
    <div
      style={idleBodyStyle}
      className="flex flex-1 items-center justify-center p-8"
    >
      <div className="flex w-full max-w-[520px] flex-col gap-3">
        <section
          className={clsx(
            "rounded-xl border-2 bg-white dark:bg-slate-900 transition-colors duration-150",
            isLoading
              ? "border-slate-200 dark:border-slate-700"
              : "border-dashed border-slate-300 dark:border-slate-600 hover:border-slate-400 dark:hover:border-slate-500",
          )}
        >
          <div className="flex min-h-[196px] flex-col items-center justify-center gap-3 px-6 py-8 text-center">
            {stage.kind === "loading" ? (
              <LoadingIndicator
                filename={stage.filename}
                status={stage.status}
                fraction={stage.fraction}
              />
            ) : (
              <IdlePrompt onFiles={open} />
            )}
          </div>
          <p className="flex items-center justify-center gap-1.5 border-t border-slate-100 dark:border-slate-800 px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
            <LockClosedIcon aria-hidden="true" />
            Your model never leaves your browser.
          </p>
        </section>

        {/* Always present: an empty flex item keeps the approved idle spacing
            (24 px), and a live region that already exists is announced
            reliably when the note appears. */}
        <div role="alert">
          {stage.kind === "error" && (
            <div className="motion-rise flex items-start gap-2 rounded-md border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-[13px] text-red-800 dark:text-red-200">
              <CrossCircledIcon
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-red-600 dark:text-red-400"
              />
              <p className="break-words">
                <strong className="font-semibold">
                  Couldn't open the file.
                </strong>{" "}
                {stage.message}
              </p>
            </div>
          )}
        </div>

        <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3">
          <h2 className={`${SECTION_LABEL} mb-1.5`}>CORENET X checks</h2>
          <ul>
            {Object.entries(CHECK_LABELS).map(([id, label]) => (
              <li key={id} className={ROW}>
                <span
                  aria-hidden="true"
                  className="mx-auto size-3.5 rounded-full border-[1.5px] border-dashed border-slate-400 dark:border-slate-500"
                />
                <span>{label}</span>
              </li>
            ))}
            <li className={ROW}>
              <InfoCircledIcon
                aria-hidden="true"
                className="mx-auto text-slate-400 dark:text-slate-500"
              />
              <span>Site &amp; lot</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                SLA lot, URA land use
              </span>
            </li>
          </ul>
          <p className="mt-1.5 border-t border-slate-100 dark:border-slate-800 pt-2 text-xs text-slate-500 dark:text-slate-400">
            <strong className={BOLD}>Check</strong> only reads the file.{" "}
            <strong className={BOLD}>Fix</strong> changes it only when you
            choose to.
          </p>
        </section>
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          Independent tool. Not affiliated with or endorsed by CORENET X, BCA,
          URA, SLA or any other authority.
        </p>
      </div>

      {isDragOver && (
        <div
          aria-hidden="true"
          className="motion-fade-in fixed inset-0 z-50 flex items-center justify-center bg-accent-50/90 dark:bg-accent-950/80 backdrop-blur-[2px]"
        >
          <div className="pointer-events-none absolute inset-3 rounded-xl border-2 border-dashed border-accent-600 dark:border-accent-400" />
          <div className="flex flex-col items-center gap-3 text-lg font-semibold text-accent-800 dark:text-accent-200">
            <span className="flex size-14 items-center justify-center rounded-xl bg-white dark:bg-slate-900 text-accent-700 dark:text-accent-400">
              <UploadIcon width={26} height={26} />
            </span>
            Drop to open
          </div>
        </div>
      )}
    </div>
  );
}

/** A file dragged anywhere over the window opens on drop.
 *  Only drags that carry files count; text drags are left to the browser.
 *  While loading, the drop is swallowed (so the browser doesn't navigate to
 *  the file) but ignored. Returns whether to show the overlay. */
function useWindowFileDrop(
  isLoading: boolean,
  onFiles: (files: Array<File>) => void,
): boolean {
  const [isOver, setIsOver] = useState(false);
  const onDropFiles = useEffectEvent(onFiles);

  useEffect(() => {
    // enter/leave fire for every child crossed: count them so the overlay
    // doesn't flicker.
    let depth = 0;
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes("Files") === true;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event) || isLoading) {
        return;
      }
      depth += 1;
      setIsOver(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event) || depth === 0) {
        return;
      }
      depth -= 1;
      if (depth === 0) {
        setIsOver(false);
      }
    };
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) {
        event.preventDefault();
      }
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) {
        return;
      }
      event.preventDefault();
      depth = 0;
      setIsOver(false);
      if (!isLoading) {
        onDropFiles([...(event.dataTransfer?.files ?? [])]);
      }
    };
    globalThis.addEventListener("dragenter", onEnter);
    globalThis.addEventListener("dragleave", onLeave);
    globalThis.addEventListener("dragover", onOver);
    globalThis.addEventListener("drop", onDrop);
    return () => {
      globalThis.removeEventListener("dragenter", onEnter);
      globalThis.removeEventListener("dragleave", onLeave);
      globalThis.removeEventListener("dragover", onOver);
      globalThis.removeEventListener("drop", onDrop);
    };
  }, [isLoading]);

  return isOver && !isLoading;
}

interface IdlePromptProps {
  onFiles: (files: Array<File>) => void;
}

function IdlePrompt({ onFiles }: IdlePromptProps) {
  return (
    <>
      <span className={TILE}>
        <FileIcon width={22} height={22} aria-hidden="true" />
      </span>
      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
        Drop an .ifc file anywhere
      </h2>
      {/* The OS picker filters by acceptedFileTypes, but Safari and some
          Linux file managers ignore the hint: pickIfcFile checks again. */}
      <FileTrigger
        acceptedFileTypes={[".ifc"]}
        onSelect={(files) => {
          if (files && files.length > 0) {
            onFiles([...files]);
          }
        }}
      >
        <Button variant="primary" size="md">
          <UploadIcon aria-hidden="true" />
          Choose IFC file
        </Button>
      </FileTrigger>

    </>
  );
}

interface LoadingIndicatorProps {
  filename: string;
  status: string;
  fraction: number | null;
}

/** Same card, same height as the idle prompt, so nothing jumps. */
function LoadingIndicator({
  filename,
  status,
  fraction,
}: LoadingIndicatorProps) {
  const percent = fraction === null ? null : Math.round(fraction * 100);
  return (
    <div className="motion-fade-in flex w-full max-w-[400px] flex-col gap-2.5 text-left">
      <div className="flex items-center gap-3">
        <span className={TILE}>
          <FileIcon width={22} height={22} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p
            title={filename}
            className="truncate font-mono text-[13px] text-slate-900 dark:text-slate-100"
          >
            {filename}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{status}</p>
        </div>
        {percent !== null && (
          <span className="ml-auto font-mono text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
            {percent}%
          </span>
        )}
      </div>
      <ProgressBar
        aria-label={status}
        isIndeterminate={percent === null}
        value={percent ?? 0}
        className="relative h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      >
        {percent === null ? (
          <div className="load-indeterminate absolute inset-y-0 w-[30%] rounded-full bg-accent-700 dark:bg-accent-400" />
        ) : (
          <div
            className="h-full rounded-full bg-accent-700 dark:bg-accent-400 transition-[width] duration-150 ease-out"
            style={{ width: `${String(percent)}%` }}
          />
        )}
      </ProgressBar>
    </div>
  );
}
