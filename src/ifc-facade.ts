// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import * as Comlink from "comlink";
import { err, ok } from "neverthrow";
import { emitLog } from "#lib/log";
import { siteFormOrigin } from "#modules/ifc/corenet-form";
import type { IfcFacade } from "#modules/ifc/facade";
import type { IfcWorkerApi } from "./worker/ifc-worker";

type Promised<T> = {
  [K in keyof T]: T[K] extends (...arguments_: infer A) => infer R
    ? (...arguments_: A) => Promise<Awaited<R>>
    : never;
};

/** The worker calls the facade needs (a Comlink remote, or a fake in tests). */
export type IfcWorkerLike = Promised<Omit<IfcWorkerApi, "setLogSink">>;

const WRITE_LOCKED =
  "The open model is in CORENET X form (the IfcSite placement holds E/N/H). " +
  "Writing IfcMapConversion or zeroing the IfcSite placement would undo that. Reload the file first.";

/**
 * IfcFacade over the worker api. The facade manages the active modelID
 * internally, callers never see it.
 *
 * Write lock (second guard behind the locked UI): once Fix is
 * called on the open model — and kept unless Fix refused cleanly — and when
 * the opened file reads in CORENET X form, `writeMapConversion` and
 * `zeroSitePlacementLocation` reject: either would move the position back
 * into IfcMapConversion. `save` is never locked. A new `open` clears it.
 */
export function createIfcFacade(api: IfcWorkerLike): IfcFacade {
  let modelID: number | null = null;
  let fixLock = false;
  let siteFormLock = false;
  let runningJob: Promise<unknown> = Promise.resolve();

  function requireModel(): number {
    if (modelID === null) {
      throw new Error("No IFC model is open");
    }
    return modelID;
  }

  function requireWritable(): number {
    if (fixLock || siteFormLock) {
      throw new Error(WRITE_LOCKED);
    }
    return requireModel();
  }

  return {
    exclusive(job) {
      const run = job();
      // The caller handles a failure; `open` only waits for the end.
      runningJob = run.catch(() => null);
      return run;
    },
    async open(file, onProgress) {
      await runningJob;
      fixLock = false;
      siteFormLock = false;
      if (modelID !== null) {
        await api.closeModel(modelID).catch((error: unknown) => {
          emitLog({
            level: "warn",
            message: `Failed to close previous model: ${error instanceof Error ? error.message : String(error)}`,
          });
        });
        modelID = null;
      }
      const proxy = onProgress ? Comlink.proxy(onProgress) : undefined;
      // File is structured-cloneable, so Comlink transfers it to the
      // worker without copying the bytes into JS heap on either side.
      modelID = await api.openModel(file, proxy);
    },
    async readMetadata() {
      const metadata = await api.readMetadata(requireModel());
      if (siteFormOrigin(metadata)) {
        siteFormLock = true;
      }
      return metadata;
    },
    async extractFootprint() {
      return api.extractFootprint(requireModel());
    },
    async extractMeshes() {
      return api.extractMeshes(requireModel());
    },
    async extractSpaces() {
      return api.extractSpaces(requireModel());
    },
    async writeMapConversion(
      epsgCode,
      verticalDatum,
      parameters,
      siteReference,
      crsMetresPerUnit,
    ) {
      await api.writeMapConversion(
        requireWritable(),
        epsgCode,
        verticalDatum,
        parameters,
        siteReference,
        crsMetresPerUnit,
      );
    },
    async zeroSitePlacementLocation() {
      await api.zeroSitePlacementLocation(requireWritable());
    },
    async checkCorenetGeoref() {
      return api.checkCorenet(requireModel());
    },
    async moveGeorefToSite() {
      const id = requireModel();
      // Locked from the call: a write racing the Fix must not land.
      fixLock = true;
      const outcome = await api.fixCorenetSitePlacement(id);
      if (!outcome.ok && outcome.error.kind !== "write-failed") {
        // A clean refusal leaves the model unchanged.
        fixLock = false;
      }
      return outcome.ok ? ok(outcome.value) : err(outcome.error);
    },
    async planCorenetFix() {
      const outcome = await api.planCorenetSitePlacementFix(requireModel());
      return outcome.ok ? ok(outcome.value) : err(outcome.error);
    },
    async save() {
      return api.saveModel(requireModel());
    },
  };
}
