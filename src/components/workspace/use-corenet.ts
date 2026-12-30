import { useEffect, useState } from "react";
import type {
  CorenetCheckId,
  CorenetCheckResult,
  IfcMetadata,
  SitePlacementFixError,
} from "#modules/ifc/worker";
import {
  flippedToPass,
  type CorenetTab,
  type FixState,
  type PlanOutcome,
} from "#state/corenet-panel";
import { triggerDownload } from "../../lib/download";
import { formatBytes } from "../../lib/format";
import { emitLog } from "../../lib/log";
import { getIfc } from "../../ifc-api";
import type { CorenetNotice } from "../sidebar/cards/corenet-card";

interface UseCorenetOptions {
  filename: string;
  /** The model opened in CORENET X form: locked like after a Fix. */
  isSiteForm: boolean;
  /** After a successful Fix: the re-read metadata of the fixed model. */
  onFixed: (fresh: IfcMetadata) => void;
  onError: (message: string) => void;
}

/** Check + Fix dry run on the open model (both read-only). */
async function readCorenet(): Promise<{
  check: CorenetCheckResult;
  plan: PlanOutcome;
}> {
  const ifc = getIfc();
  const [check, plan] = await Promise.all([
    ifc.checkCorenetGeoref(),
    ifc.planCorenetFix(),
  ]);
  return {
    check,
    plan: plan.match<PlanOutcome>(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    ),
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Owns the CORENET X card: the check result, the Fix dry run, the tab, and
 * the Fix flow (Fix → save → download → re-read metadata → re-check).
 * After a Fix the placement cards lock (`isLocked`) until the
 * file is reloaded, so no IfcMapConversion / IfcSite write can undo it.
 */
export function useCorenet({
  filename,
  isSiteForm,
  onFixed,
  onError,
}: UseCorenetOptions) {
  const [check, setCheck] = useState<CorenetCheckResult | null>(null);
  const [plan, setPlan] = useState<PlanOutcome | null>(null);
  // The check itself broke (not a failing rule): `check` stays null.
  const [checkFailed, setCheckFailed] = useState(false);
  const [tab, setTab] = useState<CorenetTab>("check");
  const [fixState, setFixState] = useState<FixState>("none");
  const [clickRefusal, setClickRefusal] =
    useState<SitePlacementFixError | null>(null);
  const [notice, setNotice] = useState<CorenetNotice | null>(null);
  const [flipped, setFlipped] = useState<Array<CorenetCheckId>>([]);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  function reportCheckFailed(error: unknown) {
    setCheckFailed(true);
    emitLog({
      level: "error",
      message: `CORENET X check failed: ${errorText(error)}`,
    });
  }

  useEffect(function checkOnMount() {
    let isLive = true;
    readCorenet().then(
      (next) => {
        if (isLive) {
          setCheck(next.check);
          setPlan(next.plan);
        }
      },
      (error: unknown) => {
        if (isLive) {
          reportCheckFailed(error);
        }
      },
    );
    return () => {
      isLive = false;
    };
  }, []);

  /**
   * Re-run the check, after a write to the open model or on "Try again".
   * `georef-save` is the Check tab's Save: when it made Fix possible (it
   * wasn't before), say so.
   */
  async function recheck(kind: "georef-save" | "other") {
    const previousPlan = plan;
    setCheckFailed(false);
    setCheck(null);
    setPlan(null);
    try {
      if (fixState === "fixed") {
        // "Try again" after a Fix whose own re-read failed.
        onFixed(await getIfc().readMetadata());
      }
      const next = await readCorenet();
      setCheck(next.check);
      setPlan(next.plan);
      setClickRefusal(null);
      const wasFixable =
        previousPlan?.ok === true && previousPlan.value.changed;
      if (
        kind === "georef-save" &&
        !wasFixable &&
        next.plan.ok &&
        next.plan.value.changed
      ) {
        setNotice({ kind: "georef-saved" });
      }
    } catch (error) {
      reportCheckFailed(error);
    }
  }

  async function runFix() {
    const before = check?.checks ?? [];
    const ifc = getIfc();
    setBusyLabel("Fixing…");
    let result;
    try {
      result = await ifc.moveGeorefToSite();
    } catch (error) {
      emitLog({ level: "error", message: `Fix failed: ${errorText(error)}` });
      setBusyLabel(null);
      setFixState("must-reload");
      return;
    }
    if (result.isErr()) {
      setBusyLabel(null);
      if (result.error.kind === "write-failed") {
        setFixState("must-reload");
        return;
      }
      setClickRefusal(result.error);
      emitLog({
        level: "warn",
        message: `Fix refused, model unchanged: ${result.error.message}`,
      });
      return;
    }

    // The open model is fixed: lock now, before anything else can fail.
    setFixState("fixed");
    setBusyLabel("Preparing download…");
    let isDownloaded = false;
    try {
      const blob = await ifc.save();
      triggerDownload(blob, `corenetx-${filename}`);
      isDownloaded = true;
      emitLog({
        message: `Saved CORENET X fixed model (${formatBytes(blob.size)})`,
      });
    } catch (error) {
      onError(`Couldn't download the fixed file: ${errorText(error)}`);
    }
    if (isDownloaded) {
      setNotice({ kind: "fixed", stillFailing: null });
    }
    setTab("check");
    try {
      onFixed(await ifc.readMetadata());
      const next = await readCorenet();
      setCheck(next.check);
      setPlan(next.plan);
      setFlipped(flippedToPass(before, next.check.checks));
      setTimeout(() => {
        setFlipped([]);
      }, 1500);
      if (isDownloaded) {
        setNotice({
          kind: "fixed",
          stillFailing: next.check.checks.find((row) => !row.pass)?.id ?? null,
        });
      }
    } catch (error) {
      setCheck(null);
      setPlan(null);
      reportCheckFailed(error);
    } finally {
      setBusyLabel(null);
    }
  }

  /** "Download fixed IFC": save only, never a georef write. */
  async function runSaveFixed() {
    setBusyLabel("Preparing download…");
    try {
      const blob = await getIfc().save();
      triggerDownload(blob, `corenetx-${filename}`);
      emitLog({
        message: `Saved CORENET X fixed model (${formatBytes(blob.size)})`,
      });
    } catch (error) {
      onError(`Couldn't download the fixed file: ${errorText(error)}`);
    } finally {
      setBusyLabel(null);
    }
  }

  return {
    check,
    checkFailed,
    plan,
    tab,
    setTab(next: CorenetTab) {
      if (next === "fix" && notice?.kind === "georef-saved") {
        setNotice(null);
      }
      setTab(next);
    },
    fixState,
    // Locked after a Fix, while one runs, and when the file opened in
    // CORENET X form: no placement edit or IfcMapConversion write can undo it.
    isLocked: fixState !== "none" || busyLabel !== null || isSiteForm,
    isBusy: busyLabel !== null,
    clickRefusal,
    notice,
    flipped,
    busyLabel,
    recheck(kind: "georef-save" | "other" = "other") {
      void recheck(kind);
    },
    fix() {
      if (fixState === "none" && busyLabel === null) {
        void getIfc().exclusive(runFix);
      }
    },
    saveFixed() {
      if (fixState === "fixed" && busyLabel === null) {
        void runSaveFixed();
      }
    },
  };
}
