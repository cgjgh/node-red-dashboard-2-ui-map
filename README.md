# @cgjgh/node-red-dashboard-2-ui-map

[![npm version](https://img.shields.io/npm/v/%40cgjgh%2Fnode-red-dashboard-2-ui-map)](https://www.npmjs.com/package/@cgjgh/node-red-dashboard-2-ui-map)
[![CI](https://github.com/cgjgh/node-red-dashboard-2-ui-map/actions/workflows/ci.yml/badge.svg)](https://github.com/cgjgh/node-red-dashboard-2-ui-map/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Dashboard 2.0](https://img.shields.io/badge/FlowFuse-Dashboard%202.0-2196F3)](https://dashboard.flowfuse.com/)

A native interactive **Leaflet** map widget for **FlowFuse Node-RED Dashboard 2.0** (`@flowfuse/node-red-dashboard`).

Drop it onto any Dashboard 2.0 page without iframes, proxy redirect headaches, or external CDNs for the UI code. State is persisted in Dashboard 2's server-side datastore so markers, trails, shapes, heatmaps, and camera views survive page refreshes and synchronize across clients.

![ui-map dark theme fleet tracking, geofences, and popup preview](https://raw.githubusercontent.com/cgjgh/node-red-dashboard-2-ui-map/main/assets/preview-dark.png)

## Previews

### Heatmap Layer & GeoJSON Corridor (Light Theme)

Pure-ESM canvas thermal heatmap rendered directly over Dashboard 2.0 light tiles:

![ui-map light theme heatmap and GeoJSON corridor preview](https://raw.githubusercontent.com/cgjgh/node-red-dashboard-2-ui-map/main/assets/preview-heatmap-light.png)

### Node & Flow Overview

![ui-map Node-RED flow overview](https://raw.githubusercontent.com/cgjgh/node-red-dashboard-2-ui-map/main/assets/node-flow.png)

## Features

- **Native Dashboard 2.0 widget** (`ui-map`) using Vue 3 + Leaflet, fully bundled into `resources/ui-map.umd.js`
- **Custom inline-SVG markers** (`pin`, `circle`, `square`, `diamond`, `arrow` with `bearing` rotation), optional `mdi-*` icon glyph, pulse ring animation, and draggable markers
- **Live tracking trails** (`track: true` or global `autoTrack`) with configurable FIFO cap (`maxTrackPoints`)
- **Marker clustering** powered by `leaflet.markercluster`
- **Shapes & GeoJSON**: `circle`, `polygon`, `polyline`, `rectangle`, and `geojson`
- **Canvas heatmap layer**: pure-ESM thermal gradient heatmap (`setHeatmap`)
- **Built-in interactive draw toolbar**: drop pins, draw polylines, polygons, and circles directly on the dashboard and emit them back to Node-RED
- **Multiple & offline tile servers**: Auto Light/Dark (follows Dashboard 2.0 theme), OpenStreetMap, Esri Light/Dark Gray Canvas, OpenTopoMap, Esri Satellite, Custom **XYZ**, and Custom **WMS**
- **Responsive layout**: `ResizeObserver` keeps tiles sharp across sidebar/tab switches
- **Safe by default**: strips `<script>`, `<iframe>`, inline `on*` handlers, and `javascript:` URIs from popup/tooltip HTML unless `allowRawHtml` is enabled

## Installation

### Via Node-RED Palette Manager
1. Ensure `@flowfuse/node-red-dashboard` (`>=1.10.0`) is installed.
2. Open **Menu → Manage Palette → Install** and search for `@cgjgh/node-red-dashboard-2-ui-map`.
3. Restart Node-RED if prompted.

### From a Local Checkout
```bash
cd /path/to/node-red-dashboard-2-ui-map
npm install
npm run build

cd ~/.node-red
npm install /path/to/node-red-dashboard-2-ui-map
```
Restart Node-RED afterwards. Always install via `npm install` in `~/.node-red` so Dashboard 2.0 sees the package under `dependencies` in `package.json`.

## Usage (`msg.payload`)

Send a single object, an array of objects, or a command object. Coordinates accept `{ lat, lng }` or `{ lat, lon }`.

### Markers
```json
{
  "name": "truck-1",
  "lat": 37.7749,
  "lng": -122.4194,
  "iconShape": "arrow",
  "iconColor": "#2196F3",
  "textColor": "#ffffff",
  "mdiIcon": "truck",
  "bearing": 45,
  "pulse": true,
  "draggable": false,
  "track": true,
  "trackColor": "#1976D2",
  "layer": "Fleet",
  "tooltip": "Truck 1",
  "popup": "<b>Truck 1</b><br>Speed: 42 km/h",
  "data": { "vehicleId": "T-101" }
}
```
Delete any marker or shape by sending `{ "name": "truck-1", "deleted": true }`.

### Shapes & GeoJSON
```json
{ "name": "zone-a", "type": "circle", "lat": 37.77, "lng": -122.42, "radius": 500, "color": "#4CAF50", "fillOpacity": 0.2, "layer": "Geofences" }
{ "name": "fence-1", "type": "polygon", "points": [[37.78,-122.43],[37.78,-122.41],[37.76,-122.41]], "color": "#FF9800", "layer": "Geofences" }
{ "name": "route-1", "type": "polyline", "points": [[37.77,-122.42],[37.78,-122.40]], "color": "#2196F3", "weight": 3 }
{ "name": "box-1", "type": "rectangle", "bounds": [[37.76,-122.44],[37.78,-122.42]], "color": "#9C27B0" }
{ "name": "corridor", "type": "geojson", "geojson": { "type": "Feature", "geometry": { "type": "LineString", "coordinates": [[-122.43,37.76],[-122.40,37.78]] } } }
```

### Commands
Set `msg.payload.command` (or top-level `msg.command`):

| Command | Properties | Description |
| --- | --- | --- |
| `clear` | `layer?` | Clears all overlays (or only items in `layer`) |
| `clearTracks` | `name?` | Clears all trails (or one marker's trail) |
| `delete` | `name`, `keepTrack?` | Deletes a marker/shape and optionally preserves its trail |
| `flyTo` / `pan` | `lat`, `lng`/`lon`, `zoom?`, `animate?`, `duration?` | Smoothly moves the camera and persists the view |
| `fitBounds` | `layer?`, `padding?` | Fits viewport to all overlays (or a single layer) |
| `setLayer` | `layer` | Switches base tile layer (`auto`, `osm`, `esri-light`, `esri-dark`, `topo`, `satellite`, `custom`, `wms`) |
| `setHeatmap` | `points`, `radius?`, `blur?`, `max?` | Replaces heatmap points (`[[lat, lng, intensity], ...]`) |

### Dynamic Properties (`msg.ui_update`)
Override widget settings at runtime:
`label`, `baseLayer`, `customTileUrl`, `customTileAttribution`, `wmsLayers`, `cluster`, `showLayerControl`, `showScale`, `showCoords`, `showFitButton`, `enableDraw`, `autoTrack`, `maxTrackPoints`, `allowRawHtml`, plus standard Dashboard 2.0 `enabled`, `visible`, and `class`.

## Output Events

All interactive events emit on the node output with `msg.topic = "ui-map/<event>"`, `msg.payload.event`, and `msg._client`:

- `click`: `{ event: "click", lat, lng }`
- `marker-click`: `{ event: "marker-click", name, lat, lng, layer, data }`
- `marker-drag`: `{ event: "marker-drag", name, lat, lng, layer, data }`
- `shape-click`: `{ event: "shape-click", name, type, layer, data }`
- `draw`: `{ event: "draw", item }`
- `view`: `{ event: "view", lat, lng, zoom, bounds }`
- `layer-change`: `{ event: "layer-change", baseLayer, label }`

## Offline / Self-Hosted Tile Servers

Select **Custom XYZ Tile Server** (or **Custom WMS Server**) in the node editor and point **Tile URL** to your local tile server, e.g.:
- `http://tiles.local:8080/styles/basic/{z}/{x}/{y}.png` (TileServer GL / PMTiles proxy)
- `http://localhost:1880/tiles/{z}/{x}/{y}.png` (served from Node-RED's `httpStatic` folder)

## Development

```bash
npm install
npm test        # Run server-side mapState unit tests
npm run build   # Build resources/ui-map.umd.js
npm run dev     # Watch build with source maps
```

Import `examples/demo-flow.json` inside Node-RED for a ready-to-run fleet, geofence, heatmap, and drawing demo.

## Remote Access & Auth for Dashboard 2.0

All features in this widget work 100% standalone and offline. If you need secure remote access to your self-hosted Node-RED Editor and Dashboard 2.0 without port forwarding or `settings.js` edits—plus per-page RBAC and `msg._client.user` identity—check out **[NR Connect](https://nr-connect.com/)** (`@nr-connect/node-red`), a zero-config companion plugin I built.

## More Dashboard 2.0 Nodes

- **[ui-time-range](https://github.com/cgjgh/node-red-dashboard-2-ui-time-range)** — Grafana-style time range selector & auto-refresh toolbar
- **[ui-media](https://github.com/cgjgh/node-red-dashboard-2-ui-media)** — Image, MJPEG, video, gallery/carousel, and AI/CV overlay viewer
- **[ui-svg](https://github.com/cgjgh/node-red-dashboard-2-ui-svg)** — Two-way interactive SVG & floorplan widget with declarative bindings
- **[ui-scheduler](https://github.com/cgjgh/node-red-dashboard-2-ui-scheduler)** — Multi-language Dashboard 2.0 schedule & solar/cron builder
- **[ui-state-timeline](https://github.com/cgjgh/node-red-dashboard-2-ui-state-timeline)** — State history timeline visualization
- **[ui-slide-confirm](https://github.com/cgjgh/node-red-dashboard-2-ui-slide-confirm)** — Slide-to-confirm safety control

## Support

If you find this node useful, supporting my Node-RED Dashboard 2.0 development helps fund new widgets, features, and maintenance:

[![Buy Me A Coffee](https://cdn.buymeacoffee.com/buttons/v2/arial-blue.png)](https://www.buymeacoffee.com/cgjgh)

## License

Apache-2.0
