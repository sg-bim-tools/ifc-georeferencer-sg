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
export const REEXPORT_ADVICE =
  "CORENET X reads the IfcSite placement, so the IfcSite must carry the SVY21 E/N. Enable Shared Coordinates in Revit's IFC export so E/N reach the IfcSite.";

/** Refusal notice text, except no-map-conversion (it has links). */
export function refusalText(
  error: Exclude<SitePlacementFixError, { kind: "no-map-conversion" }>,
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
        steps: ["Set Target CRS to 3414 and download, then come back to Fix."],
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
        text: " and IfcMapConversion also moves the model. Fix would move it twice.",
        steps: [
          "Fix the export so only one of them carries the E/N, then load the new file.",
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
