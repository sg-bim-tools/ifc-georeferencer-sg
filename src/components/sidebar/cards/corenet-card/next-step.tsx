/** Next step under a failing Check-tab row. */

import type { ReactNode } from "react";
import type { CorenetCheckId } from "#modules/ifc/worker";
import { REEXPORT_CRS_ADVICE, SINGLE_SITE_TIP } from "./copy";

const strong = "font-semibold text-slate-900 dark:text-slate-100";

/** Next step under a failing row in the Check tab. */
export function nextStep(
  id: CorenetCheckId,
  context: {
    /** Fix would write and land the IfcSite in Singapore. */
    fixPossible: boolean;
    noMapConversion: boolean;
    siteIsPlaced: boolean;
    needsIfc4: boolean;
    scaleNotOne: boolean;
    fixLink: ReactNode;
  },
): ReactNode {
  switch (id) {
    case "single-site": {
      return SINGLE_SITE_TIP;
    }
    case "crs-svy21": {
      // Only when the IfcSite already holds the position (else no Fix).
      if (context.fixPossible) {
        return <>{context.fixLink} can add it. Nothing moves.</>;
      }
      if (context.needsIfc4) {
        return "Re-export from Revit as IFC4, then load the new file.";
      }
      if (context.siteIsPlaced) {
        return REEXPORT_CRS_ADVICE;
      }
      return (
        <>
          Set <b className={strong}>Target CRS</b> to 3414, then press Download
          georeferenced IFC.
        </>
      );
    }
    case "siteboundary": {
      return (
        <>
          Export the site boundary as IfcGeographicElement with ObjectType{" "}
          <b className={strong}>SITEBOUNDARY</b>.
        </>
      );
    }
    case "site-in-sg": {
      if (context.noMapConversion) {
        return (
          <>
            Place the model with <b className={strong}>Reference point</b>{" "}
            first. See Fix for the steps.
          </>
        );
      }
      if (context.fixPossible) {
        return (
          <>
            E/N are only in IfcMapConversion. {context.fixLink} can move them
            onto the IfcSite.
          </>
        );
      }
      if (context.scaleNotOne) {
        return <>Scale isn't 1. See {context.fixLink} for the steps.</>;
      }
      return reexportAdvice();
    }
  }
}

/** The IfcSite lacks the SVY21 E/N: re-export with Shared Coordinates. */
export function reexportAdvice(): ReactNode {
  return (
    <>
      CORENET X reads the IfcSite placement, so the IfcSite must carry the
      SVY21 E/N. Enable <b className={strong}>Shared Coordinates</b> in
      Revit's IFC export so E/N reach the IfcSite.
    </>
  );
}
