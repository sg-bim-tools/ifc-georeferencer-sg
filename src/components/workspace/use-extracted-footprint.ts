// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useEffect, useState } from "react";
import type { FootprintOutline } from "#modules/ifc/worker";
import type { EpochExtract } from "#state/extract-epoch";
import { getIfc } from "../../ifc-api";
import { emitLog } from "../../lib/log";

/**
 * Fire `extractFootprint()` once per Workspace mount, and again every
 * time `epoch` changes — bumped by the parent after an in-place worker
 * mutation that invalidates extracted geometry (e.g. site-placement
 * zero). Workspace is keyed by load count, so a new file remounts and
 * starts fresh.
 *
 * Returned in IFC local coordinates with its source (SITEBOUNDARY /
 * SITECOVERAGE / hull) — the projection through the active Helmert + CRS
 * happens at the consumer (MapView, the Site & lot card). `undefined`
 * while extracting, `null` when the model has no outline.
 */
export function useExtractedFootprint(
  epoch = 0,
): FootprintOutline | null | undefined {
  // Tagged with its epoch: an outline from before an epoch bump is in the
  // old local frame, so it is hidden until the new one arrives.
  const [footprint, setFootprint] =
    useState<EpochExtract<FootprintOutline | null> | null>(null);

  useEffect(
    function extract() {
      const token = { cancelled: false };
      void getIfc()
        .extractFootprint()
        .catch((error: unknown) => {
          emitLog({
            level: "error",
            message: `Footprint extraction failed: ${error instanceof Error ? error.message : String(error)}`,
          });
          return null;
        })
        .then((outline) => {
          if (!token.cancelled) {
            setFootprint({ epoch, value: outline });
          }
        });
      return () => {
        token.cancelled = true;
      };
    },
    [epoch],
  );

  return footprint?.epoch === epoch ? footprint.value : undefined;
}
