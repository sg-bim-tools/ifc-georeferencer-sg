// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import * as Comlink from "comlink";
import type { IfcFacade } from "#modules/ifc/facade";
import { emitLog, type LogEntry } from "#lib/log";
import { createIfcFacade } from "./ifc-facade";
import IfcWorker from "./worker/ifc-worker?worker";
import type { IfcWorkerApi } from "./worker/ifc-worker";

/**
 * Lazy-instantiated IfcFacade backed by a web-ifc Web Worker (the facade
 * itself, with its write lock, is `createIfcFacade`). Swap the
 * implementation here to switch IFC backends.
 */

let instance: { facade: IfcFacade; worker: Worker } | null = null;

export function getIfc(): IfcFacade {
  if (instance) {
    return instance.facade;
  }

  const worker = new IfcWorker();
  const api = Comlink.wrap<IfcWorkerApi>(worker);

  // Forward worker-side log entries into the main-thread log store.
  void api.setLogSink(
    Comlink.proxy((entry: LogEntry) => {
      emitLog({
        level: entry.level,
        source: "worker",
        message: entry.message,
      });
    }),
  );

  const facade = createIfcFacade(api);
  instance = { facade, worker };
  return facade;
}
