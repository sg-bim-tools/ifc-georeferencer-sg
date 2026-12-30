/**
 * Strings of the CORENET X card, keyed by check id and error kind; the
 * Check-tab next steps (with bold words) are in `next-step.tsx`.
 */

import type {
  CorenetCheckId,
  SitePlacementFixError,
} from "#modules/ifc/worker";

export const CHECK_LABELS: Record<CorenetCheckId, string> = {
  "single-site": "One IfcSite only",
  "crs-svy21": "CRS is SVY21 (EPSG:3414)",
  siteboundary: "SITEBOUNDARY exists",
  "site-in-sg": "Site lands in Singapore",
};

export const SINGLE_SITE_TIP = "There shall only be 1 IfcSite in the model.";

/** When the IfcSite lacks the E/N that the model's geometry already has. */
const REEXPORT_ADVICE =
  "CORENET X reads the IfcSite placement, so the IfcSite must carry the SVY21 E/N. Enable Shared Coordinates in Revit's IFC export so E/N reach the IfcSite.";

/** The IfcSite carries map coordinates and the CRS is wrong or missing. */
export const REEXPORT_CRS_ADVICE =
  "Re-export with SVY21 (EPSG:3414) as the CRS, then load the new file.";

/** Refusal notice text, except no-map-conversion (it has links). */
export function refusalText(
  error: Exclude<SitePlacementFixError, { kind: "no-map-conversion" }>,
  siteIsPlaced = false,
): { lead: string; text: string; steps: Array<string> } {
  switch (error.kind) {
    case "multiple-sites": {
      return {
        lead: `${error.count} IfcSites.`,
        text: ` ${SINGLE_SITE_TIP}`,
        steps: [],
      };
    }
    case "schema-unsupported": {
      return {
        lead: `${error.schema} file.`,
        text: " Fix needs IFC4.",
        steps: ["Re-export from Revit as IFC4, then load the new file."],
      };
    }
    case "crs-not-svy21": {
      return {
        lead: `CRS is ${error.name ?? "unnamed"},`,
        text: " not SVY21.",
        steps: [
          siteIsPlaced
            ? REEXPORT_CRS_ADVICE
            : "Set Target CRS to 3414 and download, then come back to Fix.",
        ],
      };
    }
    case "scale-not-one": {
      return {
        lead: `Scale is ${Number(error.scale.toPrecision(10))}, not 1.`,
        text: ` CORENET X reads only the IfcSite, which would land ${error.shiftMetres.toFixed(error.shiftMetres < 1 ? 3 : 1)} m off.`,
        steps: [
          "In Rotation & scale, set Scale to 1. In Check, press Download georeferenced IFC, then come back to Fix.",
          "Opened again after a survey fit? Fit the same points again before you set Scale, or the model moves.",
        ],
      };
    }
    case "scale-left-over": {
      return {
        lead: `Scale is ${Number(error.scale.toPrecision(10))}, not 1.`,
        text: ` If version 1.0.0 of this app fixed this file, its IfcSite is ${error.shiftMetres.toFixed(error.shiftMetres < 1 ? 3 : 1)} m off.`,
        steps: [
          "Go back to the original export, georeference it with Scale 1, then run Fix on that file.",
        ],
      };
    }
    case "unsupported-scaled-map-conversion": {
      return {
        lead: "IfcMapConversionScaled",
        text: " (IFC4.3) isn't supported yet.",
        steps: ["Re-export from Revit as IFC4, then load the new file."],
      };
    }
    case "invalid-map-conversion": {
      return {
        lead: "IfcMapConversion",
        text: " has an impossible value (scale 0 or no direction).",
        steps: ["Re-export from Revit, then load the new file."],
      };
    }
    case "invalid-placement": {
      return {
        lead: `IfcSite placement #${error.placementId}`,
        text: " has no position.",
        steps: ["Re-export from Revit, then load the new file."],
      };
    }
    case "site-already-in-sg": {
      return {
        lead: "IfcSite already has Singapore E/N",
        text: " and the file has an IfcMapConversion or IfcRigidOperation on top. Fix could move the model twice.",
        steps: [
          "Fix the export so only the IfcSite carries the E/N, then load the new file.",
        ],
      };
    }
    case "boundary-already-in-sg": {
      return {
        lead: "SITEBOUNDARY already has Singapore E/N",
        text: " but the IfcSite doesn't. Fix would move the SITEBOUNDARY again.",
        steps: [REEXPORT_ADVICE],
      };
    }
    case "no-site": {
      return {
        lead: "No IfcSite",
        text: " in this model.",
        steps: ["Re-export from Revit with the site included."],
      };
    }
  }
}
