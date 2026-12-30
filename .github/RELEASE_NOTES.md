Fixes from a full review of the app. **If you use 1.0.0, switch to this version**: 1.0.0 doubled every apostrophe in the IFC file each time it saved. If a file you saved with 1.0.0 has names with doubled apostrophes, go back to the original export and save it again with this version. The same goes for files that 1.0.0's **Fix** wrote from a survey fit with a `Scale` other than 1: their `IfcSite` can be metres off, and Fix now says so when you open them.

**Open the app:** https://sg-bim-tools.github.io/ifc-georeferencer-sg/ (runs in your browser; your model never leaves your computer)

### What's new
- **Saving:** apostrophes stay as they are; saving an IFC2X3 file twice works; CRS details are kept; cut-off or non-IFC files are refused instead of hanging. Loading another file while one is saving no longer gives an empty download.
- **Fix:** adds EPSG:3414 when the `IfcSite` is already in Singapore and there is no `IfcMapConversion` (nothing moves). Refuses when `Scale` is not plain unit conversion, because the `IfcSite` would land off. Also names EPSG:3414 when the `IfcSite` is in Singapore but the CRS has another name.
- **Survey points:** exact fit at any rotation, works with 2 points, and says when their distances don't match.
- **Map:** outlines of stacked or side-by-side site boundary solids are right; saved map images show the axes and markers; going from 3D back to 2D returns to the model.
- **Sidebar:** tabbing no longer rounds values, small errors no longer close the model, a CRS that doesn't cover the site is refused, and the advice texts are clearer.

![Check mode](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/02-check.jpg)

### What the app does
- **Check (default):** pass / fail for the CORENET X georeferencing rules: one `IfcSite` only, `IfcProjectedCRS` is SVY21 / EPSG:3414, a `SITEBOUNDARY` exists, the `IfcSite` placement lands in Singapore. The file is not changed.
- **Fix (opt-in):** writes the SVY21 easting, northing, height and rotation onto the `IfcSite` placement, names EPSG:3414 and zeroes `IfcMapConversion`. Refuses, file unchanged, when it can't do this safely.
- **Site & lot:** matches the `SITEBOUNDARY` against SLA land lots and shows the URA Master Plan 2025 land use and plot ratio (indicative only).
- **Map:** OneMap basemaps, SG address search, 3D view with buildings and trees, save a map image.

![Fix mode](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/03-fix.jpg)
![3D view](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/04-3d.jpg)

Screenshots use a made-up demo building.

**Disclaimer.** IFC Georeferencer SG is an independent, unofficial tool. It is not affiliated with, endorsed by or connected to CORENET X, the Building and Construction Authority (BCA), the Urban Redevelopment Authority (URA), the Singapore Land Authority (SLA) or any other Singapore government agency or authority, nor with Bedrock.engineer or buildingSMART. A pass here does not mean a submission will be accepted: always check against the official CORENET X requirements. Provided as is, without warranty (see LICENSE).

Based on [IFC Georeferencer](https://github.com/bedrock-engineer/ifc-georeferencer) by Bedrock.engineer for buildingSMART Nederland (Apache 2.0). See NOTICE for what changed.
