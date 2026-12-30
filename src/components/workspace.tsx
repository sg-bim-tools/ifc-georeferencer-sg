// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import {
  Activity,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";
import type { ReactNode } from "react";
import { Cross2Icon, DownloadIcon } from "@radix-ui/react-icons";
import { Button, Tab, TabList, TabPanel, Tabs } from "react-aria-components";

import {
  buildSidecar,
  localOriginsEqual,
  parseSidecar,
  sidecarFilenameFor,
  sidecarToParams,
  type SidecarError,
} from "#lib/ifcgref-sidecar";
import { deriveSaveStripMode, isSiteInSg } from "#state/corenet-panel";
import { triggerDownload } from "#lib/download";
import { emitLog } from "#lib/log";
import { keepSurveyCentre, type HelmertParams } from "#modules/helmert/solve";
import type { IfcMetadata } from "#modules/ifc/worker";
import { getIfc } from "../ifc-api";
import {
  deriveGeorefView,
  siteFormDisplayParameters,
  siteFormOrigin,
} from "#state/georef-status/derive-view";
import {
  derivePickBlockedReason,
  deriveSaveBlockedReason,
  deriveSaveWarning,
  findingToLogMessage,
} from "#state/georef-status/format";
import { deriveOverlaySignals } from "#state/georef-status/overlay-signals";
import {
  deriveCoordinateOperationLabel,
  deriveMapReferences,
} from "#state/georef-status/references";
import { findingKey, type MapOverlaySignals } from "#state/georef-status/types";
import {
  anchorParams,
  anchorSurveyPoints,
  initialAnchor,
  initialEpsgFromMetadata,
  isOffsetDoubled,
  makeAnchorReducer,
  predictWriteEntity,
} from "#state/workspace";
import { MapView, type MapViewHandle } from "./map/map-view";
import { AnchorCard } from "./sidebar/cards/anchor-card";
import { CorenetCard } from "./sidebar/cards/corenet-card";
import { WrenchIcon } from "./sidebar/cards/corenet-card/icons";
import { RotationCard } from "./sidebar/cards/rotation-card";
import { SaveCard } from "./sidebar/cards/save-card";
import { SiteLotCard } from "./sidebar/cards/site-lot-card";
import { SourceCard } from "./sidebar/cards/source-card";
import { SurveyPointsCard } from "./sidebar/cards/survey-points-card";
import { TargetCrsCard } from "./sidebar/cards/target-crs-card";
import { Sidebar } from "./sidebar/sidebar";
import { createHelmertSolver } from "./workspace/helmert-solve";
import { useAnchorPick } from "./workspace/use-anchor-pick";
import { useCorenet } from "./workspace/use-corenet";
import { useExtractedFootprint } from "./workspace/use-extracted-footprint";
import { useExtractedSpaces } from "./workspace/use-extracted-spaces";
import { useIfcWrite } from "./workspace/use-ifc-write";
import { useLotCheck } from "./workspace/use-lot-check";
import { useTargetCrs } from "./workspace/use-target-crs";

export interface WorkspaceProps {
  filename: string;
  metadata: IfcMetadata;
  /** Reopen the same file from disk (after a Fix stopped part-way). */
  onReload: () => void;
}

export function Workspace({
  filename,
  metadata: initialMetadata,
  onReload,
}: WorkspaceProps) {
  // Metadata lives locally so in-place worker mutations (e.g. site-
  // placement zero from the baked-origin warning) can refresh it without
  // bouncing through app.tsx. The prop only seeds — a new file remounts
  // Workspace via `key={loadCount}` at the parent, which re-seeds.
  const [metadata, setMetadata] = useState(initialMetadata);

  // Bumped after a worker mutation that invalidates extracted geometry
  // (footprint/spaces). The extraction hooks re-fetch on epoch change.
  const [extractEpoch, setExtractEpoch] = useState(0);

  const [anchor, dispatchAnchor] = useReducer(
    makeAnchorReducer(metadata.existingGeoref),
    metadata,
    initialAnchor,
  );

  // Shown above the Save button; the model stays open.
  const [errorNote, setErrorNote] = useState<ErrorNoteState | null>(null);
  function reportError(message: string) {
    emitLog({ level: "error", message });
    setErrorNote({ message, at: performance.now() });
  }
  function clearError() {
    setErrorNote(null);
  }

  const {
    epsgCode,
    crsState,
    activeCrs,
    refusals,
    refusal: crsRefusal,
    dismissRefusal: dismissCrsRefusal,
    changeEpsg,
    replaceEpsg,
  } = useTargetCrs({
    metadata,
    currentParams: anchorParams(anchor),
    onReproject: (params) => {
      dispatchAnchor({ type: "paramsReplaced", params });
      frameNow(nextSignalsAfter(params));
    },
  });

  // Vertical datum is independent of the horizontal CRS lookup. IFC
  // stores it as a free-form IfcIdentifier, not an EPSG code, so it lives
  // here as a plain string. Initialised from the file's existing hint.
  const [verticalDatum, setVerticalDatum] = useState<string | null>(
    metadata.verticalDatumHint,
  );

  // The wide georef view: effective Helmert + provenance + map references
  // + bakedProjectedOrigin + CRS-scoped findings, in one pure derivation.
  // The bbox sanity-gate proj4 round-trip happens inside `deriveGeorefView`
  // and is what makes `useMemo` worth it (one transform per change vs. one
  // per render).
  const view = useMemo(
    () => deriveGeorefView({ metadata, activeCrs, anchor }),
    [metadata, activeCrs, anchor],
  );

  // Single emitter for CRS-scoped findings. Dedupes by `findingKey`
  const seenFindingsRef = useRef<Set<string>>(new Set());
  useEffect(
    function emitNewFindings() {
      for (const finding of view.findings) {
        const key = findingKey(finding);
        if (seenFindingsRef.current.has(key)) {
          continue;
        }
        seenFindingsRef.current.add(key);
        emitLog({
          // The seed offer is expected behavior with a verify-nudge, not
          // a problem — don't render it in warning colors.
          level: finding.kind === "ifc-site-seed-available" ? "info" : "warn",
          message: findingToLogMessage(finding),
        });
      }
    },
    [view.findings],
  );

  // `editableParameters` drives the editing surfaces (AnchorCard,
  // RotationCard) so a wildly out-of-area typed value stays visible and
  // the inline validator can fire. `effectiveParameters` is the gated
  // value — null when the helmert would project outside the active
  // CRS — and feeds everything that would crash or render NaN on bad
  // input (map overlays, write, framing, pick). See GeorefView docs.
  const { editableParameters, effectiveParameters, provenance, references } =
    view;

  // "Ignore" on the seed prompt is per-file (Workspace remounts per file
  // via `key={loadCount}`), not per-CRS — once the user has waved the
  // IfcSite location off, re-offering it on every CRS change is nagging.
  const [seedDismissed, setSeedDismissed] = useState(false);
  const seedProposal = seedDismissed ? null : view.seedProposal;

  function acceptSeed() {
    if (!seedProposal) {
      return;
    }
    dispatchAnchor({ type: "seedApplied", params: seedProposal.params });
    frameNow(nextSignalsAfter(seedProposal.params));
    emitLog({
      message:
        `Anchor set from IfcSite RefLatitude/RefLongitude → ` +
        `E ${seedProposal.params.easting.toFixed(2)}, ` +
        `N ${seedProposal.params.northing.toFixed(2)} m`,
    });
  }

  const pickBlockedReason = derivePickBlockedReason(view, activeCrs);
  const saveBlockedReason = deriveSaveBlockedReason(view);
  const saveWarning = deriveSaveWarning(
    activeCrs,
    verticalDatum,
    isOffsetDoubled(metadata.localOrigin, effectiveParameters),
  );

  const footprintOutline = useExtractedFootprint(extractEpoch);
  const footprintLocal = footprintOutline?.ring ?? null;
  const lotCheck = useLotCheck({
    outline: footprintOutline,
    activeCrs,
    parameters: effectiveParameters,
  });
  const spacesLocal = useExtractedSpaces(extractEpoch);

  // Camera framing is event-driven: solve, pick, reset, reproject, sidecar
  // each call `frameNow` directly. The two effects below cover data-arrival
  // syncs that don't have an event source — `effectiveParameters` arriving
  // from CRS-driven seeding, and `footprintLocal` resolving from the worker.
  const coordinateOperationLabel = deriveCoordinateOperationLabel(metadata);
  const overlaySignals = useMemo<MapOverlaySignals>(
    () =>
      deriveOverlaySignals({
        references,
        effectiveParameters,
        activeCrs,
        footprintLocal,
        spacesLocal,
        coordinateOperationLabel,
      }),
    [
      references,
      effectiveParameters,
      activeCrs,
      footprintLocal,
      spacesLocal,
      coordinateOperationLabel,
    ],
  );

  const mapViewRef = useRef<MapViewHandle>(null); // expose maplibre-gl a bit
  const hasFramedRef = useRef(false);
  const framedWithFootprintRef = useRef(false);

  function frameNow(signals: MapOverlaySignals) {
    hasFramedRef.current = true;
    if (signals.footprint !== null) {
      framedWithFootprintRef.current = true;
    }
    mapViewRef.current?.frameToContent(signals);
  }

  // Recompute overlay signals from a "next" params value before the dispatch
  // has committed — used by event handlers so the imperative frame call
  // doesn't have to wait a render cycle for `overlaySignals` to update.
  function nextSignalsAfter(params: HelmertParams): MapOverlaySignals {
    const nextReferences = deriveMapReferences(metadata, params, activeCrs);
    return deriveOverlaySignals({
      references: nextReferences,
      effectiveParameters: params,
      activeCrs,
      footprintLocal,
      spacesLocal,
      coordinateOperationLabel,
    });
  }

  useEffect(
    function frameOnFirstAppearance() {
      // Without a CRS nothing projects yet: wait for it.
      if (!hasFramedRef.current && effectiveParameters && activeCrs) {
        frameNow(overlaySignals);
      }
    },
    [effectiveParameters, overlaySignals, activeCrs],
  );

  useEffect(
    function promoteToFootprint() {
      if (
        hasFramedRef.current &&
        !framedWithFootprintRef.current &&
        effectiveParameters &&
        overlaySignals.footprint !== null
      ) {
        frameNow(overlaySignals);
      }
    },
    [overlaySignals, effectiveParameters],
  );

  const solve = createHelmertSolver({
    metadata,
    activeCrs,
    onSolved: ({ params, points }) => {
      dispatchAnchor({ type: "solved", params, points });
      frameNow(nextSignalsAfter(params));
    },
    onError: reportError,
  });

  // Residuals points live on `anchor.survey.points` so they stay in
  // lockstep with provenance — editing/picking/resetting/CRS-swapping
  // the anchor drops the points and the chart disappears.
  const lastFitPoints = anchorSurveyPoints(anchor);

  // CORENET X card: Check, and the opt-in Fix. After a Fix the placement
  // cards lock until reload, and every old write path below returns early,
  // so nothing can write IfcMapConversion / the IfcSite placement again and
  // undo it.
  const isSiteForm = siteFormOrigin(metadata) !== null;
  // In CORENET X form the transform is zero: the (locked) Anchor / Rotation
  // cards and the map axes show the IfcSite E/N/H and rotation instead.
  const displayParameters = siteFormDisplayParameters(
    metadata,
    editableParameters,
  );
  const corenet = useCorenet({
    filename,
    isSiteForm,
    onFixed: (fresh) => {
      cancelPickAnchor();
      setMetadata(fresh);
      dispatchAnchor({ type: "fileReloaded", existing: fresh.existingGeoref });
      setExtractEpoch((previous) => previous + 1);
      hasFramedRef.current = false;
      framedWithFootprintRef.current = false;
      // Fix names the CRS EPSG:3414; the map must read it in that CRS.
      if (epsgCode !== "3414") {
        replaceEpsg("3414");
      }
    },
    onError: reportError,
  });
  const isLocked = corenet.isLocked;

  const { busy, write } = useIfcWrite({
    filename,
    parameters: effectiveParameters,
    activeCrs,
    verticalDatum,
    siteOrigin: metadata.localOrigin,
    onError: (message) => {
      reportError(message);
      // The write may have stopped part-way: show what the model says now.
      corenet.recheck();
    },
    onSaved: () => {
      corenet.recheck("georef-save");
    },
  });

  // "Reference point" link in the CORENET X card: show that card.
  const [placementTab, setPlacementTab] = useState<"reference" | "survey">(
    "reference",
  );
  const anchorCardRef = useRef<HTMLDivElement>(null);
  function goToReferencePoint() {
    setPlacementTab("reference");
    const element = anchorCardRef.current;
    // Respect "reduce motion": jump instead of scroll, no highlight pulse.
    const reduceMotion = globalThis.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    element?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "center",
    });
    if (reduceMotion) {
      return;
    }
    element?.animate(
      [
        { boxShadow: "0 0 0 3px var(--color-slate-400)" },
        { boxShadow: "0 0 0 0 transparent" },
      ],
      { duration: 1200, easing: "ease-out" },
    );
  }

  const {
    isPickingAnchor,
    start: startPickAnchor,
    cancel: cancelPickAnchor,
    handlePicked: handleAnchorPicked,
  } = useAnchorPick({
    metadata,
    activeCrs,
    base: effectiveParameters,
    onPicked: (params) => {
      clearError();
      dispatchAnchor({ type: "picked", params });
      frameNow(nextSignalsAfter(params));
    },
    onError: reportError,
  });

  // "Remove duplicate offset from IfcSite" from the double-baked-origin
  // notice. The file already has a real IfcMapConversion that carries the
  // same offset; that's the whole double-baked condition. Just zero the
  // IfcSite placement so the combo stops double-translating, then re-read
  // metadata so localOrigin → (0,0,0) on the source card and the
  // double-baked detector stops firing.
  // useTransition shows the button as pending: this can take seconds.
  const [isClearingSitePlacement, startClear] = useTransition();
  function handleClearSitePlacement() {
    if (isLocked || !view.doubleBakedOrigin) {
      return;
    }
    clearError();
    const offset = view.doubleBakedOrigin;
    const ifc = getIfc();
    startClear(async () => {
      try {
        await ifc.zeroSitePlacementLocation();
      } catch (error) {
        reportError(
          `Failed to zero IfcSite.ObjectPlacement: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
      try {
        const fresh = await ifc.readMetadata();
        setMetadata(fresh);
        setExtractEpoch((previous) => previous + 1);
        // Let the framing effects re-fire once effectiveParameters
        // promotes from null back to a real value (the whole reason we
        // did this).
        hasFramedRef.current = false;
        framedWithFootprintRef.current = false;
        emitLog({
          message: `Zeroed IfcSite.ObjectPlacement (was (${offset.x.toFixed(2)}, ${offset.y.toFixed(2)}, ${offset.z.toFixed(2)}) m, duplicated by IfcMapConversion)`,
        });
        corenet.recheck();
      } catch (error) {
        reportError(
          `The IfcSite offset was removed, but the file couldn't be re-read: ${error instanceof Error ? error.message : String(error)}. Reload the file to see the new values.`,
        );
        corenet.recheck();
      }
    });
  }

  function handleDownloadSidecar() {
    if (!effectiveParameters || !activeCrs) {
      return;
    }

    const sidecar = buildSidecar({
      filename,
      schema: metadata.schema,
      localOrigin: metadata.localOrigin,
      activeCrs,
      verticalDatum,
      parameters: effectiveParameters,
    });
    const json = JSON.stringify(sidecar, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    triggerDownload(blob, sidecarFilenameFor(filename));

    emitLog({
      message:
        `Exported .ifcgref.json file (EPSG:${activeCrs.code}` +
        (verticalDatum ? `, vertical=${verticalDatum}` : "") +
        ")",
    });
  }

  async function handleApplySidecar(file: File) {
    if (isLocked) {
      return;
    }
    clearError();
    let text: string;

    try {
      text = await file.text();
    } catch (error) {
      reportError(`Couldn't read .ifcgref.json file: ${String(error)}`);
      return;
    }

    const parsed = parseSidecar(text);
    if (parsed.isErr()) {
      reportError(sidecarErrorMessage(parsed.error));
      return;
    }

    const sidecar = parsed.value;
    const params = sidecarToParams(sidecar);
    const originsMatch = localOriginsEqual(
      sidecar.source.localOrigin,
      metadata.localOrigin,
    );

    replaceEpsg(String(sidecar.projectedCrs.epsg));
    setVerticalDatum(sidecar.projectedCrs.verticalDatum);
    dispatchAnchor({ type: "edited", params });

    // Sidecar apply may change the active CRS (resolves async via
    // useCrsResolution). Reset the framed-state so `frameOnFirstAppearance`
    // takes over once `effectiveParameters` lands inside the new CRS's
    // bbox — calling `frameNow` synchronously here would project through
    // the *old* CRS when the sidecar EPSG differs.
    hasFramedRef.current = false;
    framedWithFootprintRef.current = false;

    emitLog({
      level: originsMatch ? "info" : "warn",
      message:
        `Applied .ifcgref.json from "${sidecar.source.filename}" ` +
        `(EPSG:${sidecar.projectedCrs.epsg}, exported ${sidecar.exportedAt})` +
        (originsMatch
          ? ""
          : " — source localOrigin differs from this file; verify placement"),
    });
  }

  // One green button; its job follows the CORENET X tab.
  const saveStrip = deriveSaveStripMode({
    tab: corenet.tab,
    fixState: corenet.fixState,
    status: corenet.check?.status ?? null,
    plan: corenet.plan,
    clickRefusal: corenet.clickRefusal,
    isSiteForm,
  });
  let saveCard: ReactNode;
  switch (saveStrip.kind) {
    case "georef": {
      saveCard = (
        <SaveCard
          busy={busy}
          canWrite={effectiveParameters !== null && saveBlockedReason === null}
          blockedReason={saveBlockedReason}
          warning={saveWarning}
          predictedWriteEntity={predictWriteEntity(
            metadata,
            effectiveParameters,
          )}
          onWrite={() => {
            if (!isLocked && !busy) {
              clearError();
              write();
            }
          }}
        />
      );
      break;
    }
    case "fix": {
      const fixMovesNothing =
        corenet.plan?.ok === true &&
        corenet.plan.value.rootPlacementsMoved === 0;
      const notes = {
        "will-write": (
          <>
            Will write:{" "}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {fixMovesNothing ? "EPSG:3414" : "IfcSite placement"}
            </span>
            <span className="text-slate-400 dark:text-slate-500">
              {fixMovesNothing
                ? " · zero IfcMapConversion"
                : " · TrueNorth · IfcMapConversion zeroed"}
            </span>
          </>
        ),
        refused: "Fix is off for this file. See CORENET X above.",
        nothing: "Nothing to fix.",
        checking: null,
      };
      saveCard = (
        <SaveCard
          busy={corenet.busyLabel !== null}
          busyLabel={corenet.busyLabel}
          canWrite={saveStrip.canFix}
          note={notes[saveStrip.note]}
          label={
            <>
              <WrenchIcon size={15} />
              Fix and download
            </>
          }
          onWrite={() => {
            // Never while the Check-tab Save is writing IfcMapConversion.
            if (!busy) {
              clearError();
              corenet.fix();
            }
          }}
        />
      );
      break;
    }
    case "fixed": {
      saveCard = (
        <SaveCard
          busy={corenet.busyLabel !== null}
          busyLabel={corenet.busyLabel}
          canWrite
          note={
            <>
              Will write:{" "}
              <span className="font-medium text-slate-700 dark:text-slate-300">
                nothing new
              </span>
              <span className="text-slate-400 dark:text-slate-500">
                {" "}
                · placement cards locked after Fix
              </span>
            </>
          }
          label={
            <>
              <DownloadIcon />
              Download fixed IFC
            </>
          }
          onWrite={() => {
            clearError();
            corenet.saveFixed();
          }}
        />
      );
      break;
    }
    case "already": {
      saveCard = (
        <SaveCard
          busy={false}
          canWrite={false}
          note="Already in the CORENET X form. Nothing to write."
          onWrite={() => {
            // Nothing to write: the IfcSite placement holds the position.
          }}
        />
      );
      break;
    }
    case "must-reload": {
      saveCard = (
        <SaveCard
          busy={false}
          canWrite={false}
          blockedReason="Reload the file before saving."
          onWrite={() => {
            // Blocked: the model may be half-written.
          }}
        />
      );
      break;
    }
  }

  return (
    <>
      <Sidebar
        saveCard={
          <>
            <ErrorNote
              note={
                errorNote ??
                (crsRefusal === null
                  ? null
                  : { message: crsRefusal, at: refusals })
              }
              onDismiss={errorNote ? clearError : dismissCrsRefusal}
            />
            {saveCard}
          </>
        }
      >
        <CorenetCard
          filename={filename}
          check={corenet.check}
          checkFailed={corenet.checkFailed}
          onRetryCheck={() => {
            corenet.recheck();
          }}
          plan={corenet.plan}
          tab={corenet.tab}
          onTabChange={(next) => {
            corenet.setTab(next);
          }}
          fixState={corenet.fixState}
          clickRefusal={corenet.clickRefusal}
          notice={corenet.notice}
          flipped={corenet.flipped}
          siteHasMapCoordinates={
            isSiteForm || view.bakedProjectedOrigin !== null
          }
          onReload={onReload}
          onGoToReferencePoint={goToReferencePoint}
          isBusy={corenet.isBusy || busy}
        />

        <SiteLotCard view={lotCheck.view} onRetry={lotCheck.retry} />

        <SourceCard
          filename={filename}
          metadata={metadata}
          siteOutsideBbox={references.siteOutsideBbox}
          activeCrsCode={activeCrs?.code ?? null}
          bakedProjectedOrigin={isLocked ? null : view.bakedProjectedOrigin}
          doubleBakedOrigin={isLocked ? null : view.doubleBakedOrigin}
          siteInSg={corenet.check && isSiteInSg(corenet.check)}
          isClearingSitePlacement={isClearingSitePlacement}
          onClearSitePlacement={handleClearSitePlacement}
          onZoomToSite={(site) => {
            mapViewRef.current?.flyToSite(site);
          }}
          canDownloadSidecar={
            effectiveParameters !== null && activeCrs !== null
          }
          onDownloadSidecar={handleDownloadSidecar}
          onApplySidecar={(file) => {
            void handleApplySidecar(file);
          }}
          isLocked={isLocked}
        />

        <Locked isLocked={isLocked}>
          <TargetCrsCard
            key={refusals}
            epsgCode={epsgCode}
            crsState={crsState}
            onChange={(code) => {
              clearError();
              void changeEpsg(code);
            }}
            fromFile={Boolean(metadata.existingGeoref?.targetCrsName)}
            verticalDatum={verticalDatum}
            onVerticalDatumChange={setVerticalDatum}
            isLocked={isLocked}
          />
        </Locked>

        <Locked isLocked={isLocked}>
          <Tabs
            selectedKey={placementTab}
            onSelectionChange={(key) => {
              setPlacementTab(key === "survey" ? "survey" : "reference");
            }}
            className="space-y-2"
          >
            <TabList
              aria-label="Georeferencing method"
              className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1 text-xs font-medium"
            >
              <Tab
                id="reference"
                className="cursor-pointer rounded-md px-3 py-1.5 text-center text-slate-600 dark:text-slate-400 outline-none transition-[background-color,color,box-shadow] duration-150 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-hovered:text-slate-900 dark:data-hovered:text-slate-100 data-selected:bg-white dark:data-selected:bg-slate-900 data-selected:text-accent-700 dark:data-selected:text-accent-400 data-selected:shadow-sm"
              >
                Reference point
              </Tab>

              <Tab
                id="survey"
                className="cursor-pointer rounded-md px-3 py-1.5 text-center text-slate-600 dark:text-slate-400 outline-none transition-[background-color,color,box-shadow] duration-150 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-hovered:text-slate-900 dark:data-hovered:text-slate-100 data-selected:bg-white dark:data-selected:bg-slate-900 data-selected:text-accent-700 dark:data-selected:text-accent-400 data-selected:shadow-sm"
              >
                Survey points
              </Tab>
            </TabList>

            <TabPanel id="reference" shouldForceMount>
              {({ isInert }) => (
                <Activity mode={isInert ? "hidden" : "visible"}>
                  <div
                    ref={anchorCardRef}
                    className="motion-fade-in rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3"
                  >
                    <AnchorCard
                      isLocked={isLocked}
                      parameters={displayParameters}
                      activeCrs={activeCrs}
                      provenance={provenance}
                      isPicking={isPickingAnchor}
                      canResetToFile={Boolean(metadata.existingGeoref)}
                      pickBlockedReason={pickBlockedReason}
                      seedProposal={seedProposal}
                      onAcceptSeed={acceptSeed}
                      onDismissSeed={() => {
                        setSeedDismissed(true);
                      }}
                      onEdit={(params) => {
                        clearError();
                        dispatchAnchor({ type: "edited", params });
                      }}
                      onStartPick={startPickAnchor}
                      onCancelPick={cancelPickAnchor}
                      onResetToFile={() => {
                        clearError();
                        dispatchAnchor({ type: "resetToFile" });
                        setVerticalDatum(metadata.verticalDatumHint);
                        // The file's E/N belong to the file's CRS.
                        const fileEpsg = initialEpsgFromMetadata(metadata);
                        if (fileEpsg !== epsgCode) {
                          replaceEpsg(fileEpsg);
                          hasFramedRef.current = false;
                          framedWithFootprintRef.current = false;
                          return;
                        }
                        const fileParams = metadata.existingGeoref?.helmert;
                        if (fileParams) {
                          frameNow(nextSignalsAfter(fileParams));
                        }
                      }}
                    />
                  </div>
                </Activity>
              )}
            </TabPanel>

            <TabPanel id="survey" shouldForceMount>
              {({ isInert }) => (
                <Activity mode={isInert ? "hidden" : "visible"}>
                  <div className="motion-fade-in rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
                    <SurveyPointsCard
                      metadata={metadata}
                      activeCrs={activeCrs}
                      busy={busy}
                      onSolve={(request) => {
                        clearError();
                        solve(request);
                      }}
                      lastFitPoints={lastFitPoints}
                      currentParams={effectiveParameters}
                    />
                  </div>
                </Activity>
              )}
            </TabPanel>
          </Tabs>
        </Locked>

        <Locked isLocked={isLocked}>
          <RotationCard
            isLocked={isLocked}
            parameters={displayParameters}
            provenance={provenance}
            onParametersChange={(params: HelmertParams) => {
              clearError();
              // A new scale after a survey fit: the points stay in place, and
              // the residuals show what the new scale costs.
              if (
                lastFitPoints &&
                params.rotation === displayParameters?.rotation
              ) {
                dispatchAnchor({
                  type: "solved",
                  params: keepSurveyCentre(lastFitPoints, params),
                  points: lastFitPoints,
                });
                return;
              }
              dispatchAnchor({ type: "edited", params });
            }}
            metadata={metadata}
            activeCrs={activeCrs}
          />
        </Locked>
      </Sidebar>

      <MapView
        ref={mapViewRef}
        parameters={effectiveParameters}
        activeCrs={activeCrs}
        overlaySignals={overlaySignals}
        isPickingAnchor={isPickingAnchor}
        onAnchorPicked={handleAnchorPicked}
        onCancelPickAnchor={cancelPickAnchor}
        residualsPoints={lastFitPoints}
        hasSpaces={(spacesLocal?.length ?? 0) > 0}
        siteFormParameters={isSiteForm ? displayParameters : null}
        modelEpoch={extractEpoch}
        fileName={filename}
      />
    </>
  );
}

/** What just went wrong, pinned above the Save button until dismissed. */
interface ErrorNoteState {
  message: string;
  /** Makes the same message a second time a new note, so it shows again. */
  at: number;
}

function ErrorNote({
  note,
  onDismiss,
}: {
  note: ErrorNoteState | null;
  onDismiss: () => void;
}) {
  return (
    <div role="alert">
      {note && (
        <div
          key={note.at}
          className="motion-rise flex items-start gap-2 border-t border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-800 dark:text-red-200"
        >
          <p className="min-w-0 flex-1 break-words">{note.message}</p>
          <Button
            aria-label="Dismiss"
            onPress={onDismiss}
            className="flex-none cursor-pointer rounded-md p-0.5 outline-none hover:bg-red-100 dark:hover:bg-red-900/40 focus-visible:ring-2 focus-visible:ring-accent-600 dark:focus-visible:ring-accent-400"
          >
            <Cross2Icon />
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Placement card wrapper: after a CORENET X Fix it is dimmed and inert
 * (no clicks, no focus, inputs unreachable) until the file is reloaded.
 */
function Locked({
  isLocked,
  children,
}: {
  isLocked: boolean;
  children: ReactNode;
}) {
  return (
    <div
      inert={isLocked}
      className={
        isLocked
          ? "pointer-events-none select-none opacity-50 transition-opacity duration-200"
          : "transition-opacity duration-200"
      }
    >
      {children}
    </div>
  );
}

function sidecarErrorMessage(error: SidecarError): string {
  switch (error.kind) {
    case "invalid-json": {
      return "ifcgref.json file isn't valid JSON.";
    }
    case "unsupported-version": {
      return `ifcgref.json formatVersion ${String(error.got)} isn't supported by this app.`;
    }
    case "schema-mismatch": {
      return "ifcgref.json shape doesn't match the expected schema.";
    }
  }
}
