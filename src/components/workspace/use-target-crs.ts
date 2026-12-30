// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useState } from "react";
import { type CrsDef } from "#modules/crs";
import type { HelmertParams } from "#modules/helmert/solve";
import { emitLog } from "../../lib/log";
import {
  initialEpsgFromMetadata,
  reprojectAnchorOnCrsChange,
} from "#state/workspace";
import type { IfcMetadata } from "#modules/ifc/worker";
import { useCrsResolution } from "#lib/use-crs-resolution";

interface UseTargetCrsOptions {
  metadata: IfcMetadata;
  /** Current anchor params if any — used to decide whether an EPSG swap
   * should round-trip the anchor through lat/lon. */
  currentParams: HelmertParams | null;
  onReproject: (params: HelmertParams) => void;
}

/**
 * Owns the target-CRS input state: the typed EPSG code, the async
 * resolution of that code via proj4 / epsg.io, and the "swap CRS while
 * preserving the anchor's geographic position" workflow.
 */
export function useTargetCrs({
  metadata,
  currentParams,
  onReproject,
}: UseTargetCrsOptions) {
  const [epsgCode, setEpsgCode] = useState(() =>
    initialEpsgFromMetadata(metadata),
  );
  const crsState = useCrsResolution(epsgCode);
  const activeCrs: CrsDef | null =
    crsState.kind === "ready" ? crsState.def : null;

  // The anchor's CRS while the typed code can't be found: its E/N still
  // belong to that one, so the next good code reprojects from it.
  const [strandedEpsg, setStrandedEpsg] = useState<number | null>(null);

  // Counts refused codes: the field restarts from the code that stays.
  const [refusals, setRefusals] = useState(0);
  // Why the last code was refused. Own state, cleared by the next CRS change
  // only: pressing Download commits the field and would clear a shared error.
  const [refusal, setRefusal] = useState<string | null>(null);

  async function changeEpsg(nextCode: string) {
    setRefusal(null);
    const nextEpsg = Number.parseInt(nextCode, 10);
    const previousEpsg = activeCrs?.code ?? strandedEpsg;
    if (
      !currentParams ||
      previousEpsg === null ||
      !Number.isFinite(nextEpsg) ||
      nextEpsg === previousEpsg
    ) {
      setEpsgCode(nextCode);
      return;
    }

    const result = await reprojectAnchorOnCrsChange({
      parameters: currentParams,
      previousEpsg,
      nextEpsg,
    });
    // 3414 is never refused: the app tells people to set it. E/N that don't
    // fit SVY21 then show as invalid, which blocks the download.
    if (
      result.isErr() &&
      result.error.kind === "outside-new-crs" &&
      nextEpsg !== 3414
    ) {
      setRefusals((previous) => previous + 1);
      const message = `EPSG:${nextEpsg} doesn't cover this position, so EPSG:${previousEpsg} stays.`;
      setRefusal(message);
      emitLog({ level: "error", message });
      return;
    }
    setEpsgCode(nextCode);

    if (result.isErr()) {
      const { error } = result;
      if (error.kind === "lookup-failed") {
        // The CRS card already says so; keep the model open.
        setStrandedEpsg(previousEpsg);
        emitLog({
          level: "warn",
          message: `EPSG:${nextEpsg} lookup failed (${error.cause.kind}): the anchor stays in EPSG:${previousEpsg}`,
        });
        return;
      }
      // The old CRS was the wrong one for these E/N: keep the numbers.
      setStrandedEpsg(null);
      emitLog({
        level: "warn",
        message: `E/N don't fit EPSG:${previousEpsg}: kept unchanged for EPSG:${nextEpsg}`,
      });
      return;
    }
    setStrandedEpsg(null);
    onReproject(result.value);
    emitLog({
      message: `Re-projected anchor from EPSG:${previousEpsg} to EPSG:${nextEpsg}`,
    });
  }

  /**
   * Set the EPSG code directly, bypassing the swap-time reprojection.
   * Used by sidecar import: the sidecar's E/N/H are authoritative for the
   * new CRS, so reprojecting the *old* anchor would discard the values
   * we're about to apply.
   */
  function replaceEpsg(nextCode: string) {
    setRefusal(null);
    setStrandedEpsg(null);
    setEpsgCode(nextCode);
  }

  return {
    epsgCode,
    crsState,
    activeCrs,
    refusals,
    refusal,
    dismissRefusal: () => {
      setRefusal(null);
    },
    changeEpsg,
    replaceEpsg,
  };
}
