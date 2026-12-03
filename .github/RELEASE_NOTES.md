First public release of **IFC Georeferencer SG**: check, and if you choose, fix the georeferencing of an IFC model for a Singapore CORENET X submission. Runs in your browser; your model never leaves your computer.

**Open the app:** https://sg-bim-tools.github.io/ifc-georeferencer-sg/

![Check mode](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/02-check.jpg)

### What it does
- **Check (default):** pass / fail for the CORENET X georeferencing rules: one `IfcSite` only, `IfcProjectedCRS` is SVY21 / EPSG:3414, a `SITEBOUNDARY` exists, the `IfcSite` placement lands in Singapore. The file is not changed.
- **Fix (opt-in):** writes the SVY21 easting, northing, height and rotation onto the `IfcSite` placement, names EPSG:3414 and zeroes `IfcMapConversion`. Refuses, file unchanged, when it can't do this safely.
- **Site & lot:** matches the `SITEBOUNDARY` against SLA land lots and shows the URA Master Plan 2025 land use and plot ratio (indicative only).
- **Map:** OneMap basemaps, SG address search, 3D view with buildings and trees, save a map image.

![Fix mode](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/03-fix.jpg)
![3D view](https://github.com/sg-bim-tools/ifc-georeferencer-sg/raw/main/docs/screenshots/04-3d.jpg)

Screenshots use a made-up demo building.

**Disclaimer.** IFC Georeferencer SG is an independent, unofficial tool. It is not affiliated with, endorsed by or connected to CORENET X, the Building and Construction Authority (BCA), the Urban Redevelopment Authority (URA), the Singapore Land Authority (SLA) or any other Singapore government agency or authority, nor with Bedrock.engineer or buildingSMART. A pass here does not mean a submission will be accepted: always check against the official CORENET X requirements. Provided as is, without warranty (see LICENSE).

Based on [IFC Georeferencer](https://github.com/bedrock-engineer/ifc-georeferencer) by Bedrock.engineer for buildingSMART Nederland (Apache 2.0). See NOTICE for what changed.
