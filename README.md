# IFC Georeferencer SG

Check, and if you want, fix the georeferencing of an IFC model for a
Singapore CORENET X submission.

> **Disclaimer.** IFC Georeferencer SG is an independent, unofficial tool. It is not affiliated with, endorsed by or connected to CORENET X, the Building and Construction Authority (BCA), the Urban Redevelopment Authority (URA), the Singapore Land Authority (SLA) or any other Singapore government agency or authority, nor with Bedrock.engineer or buildingSMART. A pass here does not mean a submission will be accepted: always check against the official CORENET X requirements. Provided as is, without warranty (see LICENSE).

**Runs entirely in your browser. Your model never leaves your computer.**
Parsing, checking, fixing and saving all happen on your machine, and no
account is needed. (The app does reach the network for basemaps, search and
fonts; see [Network](#network).)

![Check mode: CORENET X checks and the site on the OneMap basemap](docs/screenshots/02-check.jpg)

## What it does

CORENET X reads a model's site position from the `IfcSite` placement in
SVY21 (EPSG:3414). This tool opens an IFC file and shows where it stands.

- **Check mode (default).** Pass / fail for the CORENET X georeferencing
  rules, without changing the file:
  - there is exactly one `IfcSite`;
  - `IfcProjectedCRS` is SVY21 / EPSG:3414;
  - a `SITEBOUNDARY` exists;
  - the `IfcSite` placement lands in Singapore.
- **Fix mode (opt-in).** Writes the SVY21 easting, northing, height and
  rotation onto the `IfcSite` placement, names EPSG:3414 in
  `IfcProjectedCRS`, and zeroes `IfcMapConversion` so viewers do not apply
  the shift twice. `TrueNorth` turns with the model, so nothing moves in the
  real world. Fix mode refuses (and leaves the file unchanged) when it
  cannot do this safely, for example with more than one `IfcSite`, an
  IFC2X3 file, a `Scale` that is not plain unit conversion, or an offset on
  top of an `IfcSite` or `SITEBOUNDARY` that already has Singapore
  coordinates (applying it would move the model twice).
- **See it in place.** The site outline (from `SITEBOUNDARY` /
  `SITECOVERAGE`) on a OneMap basemap, or a 3D view of the model.
- **Find a place.** Search Singapore postal codes and buildings.

An empty `IfcMapConversion.Scale` is read as the unit ratio (model unit ÷
map unit, e.g. mm → m = 0.001), as seen in Revit exports.

## Network

Your IFC model is never uploaded: it is read, checked, fixed and saved in
your browser. The app does contact these third-party hosts for map data,
search and fonts:

| Host | What for | When |
|---|---|---|
| `www.onemap.gov.sg` | OneMap basemap tiles and logo; address search | Basemap: always (default). Search: only with your OneMap token |
| `nominatim.openstreetmap.org` | Address search | No OneMap token, when you press Enter |
| `tile.openstreetmap.org` | OpenStreetMap basemap | When chosen |
| `a/b/c.tile.opentopomap.org` | OpenTopoMap basemap | When chosen |
| `tiles.mapterhorn.com` | 3D terrain | 3D view |
| `tiles.overturemaps.org` | 3D buildings (Overture Maps) | 3D view, Buildings on |
| `tiles.openfreemap.org` | 3D buildings fallback; lot-number label fonts | 3D fallback; Lots layer labels (zoom 16+) |
| `cdn.proj.org` | Datum-shift grids for some non-Singapore CRSs | Only when such a CRS is used |
| `fonts.googleapis.com`, `fonts.gstatic.com` | IBM Plex fonts | Page load |
| Any tile URL you add | Your custom basemap | When chosen |

Search sends the text you type; tile requests send the map area in view.

## OneMap token

Address search uses [OneMap](https://www.onemap.gov.sg/) when you paste your
own OneMap token (lock button next to the search box). The token is kept in
your browser only, with a Clear button. Without a token, search uses
OpenStreetMap Nominatim when you press Enter. OneMap basemaps need no token.

## Screenshots

| Check | Fix | 3D |
|---|---|---|
| ![Check](docs/screenshots/02-check.jpg) | ![Fix](docs/screenshots/03-fix.jpg) | ![3D](docs/screenshots/04-3d.jpg) |

Screenshots use a made-up demo building on an open-data land lot.

## Run it locally

Needs [Node.js](https://nodejs.org/) 22 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # static site in dist/
```

## Publish on GitHub Pages

In the repository settings, set Pages to "GitHub Actions", then run the
**Deploy to GitHub Pages** workflow from the Actions tab. It only runs when
started by hand.

## Credits

Based on [IFC Georeferencer](https://github.com/bedrock-engineer/ifc-georeferencer)
by [Bedrock.engineer](https://bedrock.engineer) for buildingSMART Nederland,
licensed under Apache 2.0. See [NOTICE](NOTICE) for what was changed.

Basemaps and address search: [OneMap](https://www.onemap.gov.sg/) (Singapore
Land Authority) and [OpenStreetMap](https://www.openstreetmap.org/copyright).

Land lots and land use: contains information from SLA Cadastral Land Parcel
(`d_e7395d743076a2bcc487b0d12b9bf33b`) and URA Amendment to
Master Plan 2025 Land Use Layer (`d_7a03324bed531cdff76a16239b0e84e1`). The
trees layer's land mask uses URA Master Plan 2019 Planning Area Boundary (No Sea)
(`d_4765db0e87b9c86336792efe8a1f7a66`). All three are from
[data.gov.sg](https://data.gov.sg), made available under the
[Singapore Open Data Licence v1.0](https://data.gov.sg/open-data-licence).
Lot-number labels use Noto Sans fonts served by
[OpenFreeMap](https://openfreemap.org).

IFC parsing: [web-ifc](https://github.com/ThatOpen/engine_web-ifc). Map:
[MapLibre GL JS](https://maplibre.org/). CRS transforms:
[proj4js](https://github.com/proj4js/proj4js).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The built site also ships `LICENSE.txt`, `NOTICE.txt` and
`THIRD_PARTY_LICENSES.txt` (the license text of every bundled library;
written by `scripts/build-licenses.mjs`, the build stops if one is missing).
