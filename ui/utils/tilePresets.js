export const TILE_PRESETS = {
  osm: {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  },
  'esri-light': {
    label: 'Light Gray (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    refUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 16
  },
  'esri-dark': {
    label: 'Dark Gray (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    refUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 16
  },
  topo: {
    label: 'Topo (OpenTopoMap)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    maxZoom: 17
  },
  satellite: {
    label: 'Satellite (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19
  }
}

const LEGACY_ALIASES = {
  'carto-light': 'esri-light',
  'carto-dark': 'esri-dark'
}

export function createBaseLayers (L, config = {}) {
  const layers = {}
  const maxZoom = Number(config.maxZoom) || 19
  const minZoom = Number(config.minZoom) || 1

  for (const [key, preset] of Object.entries(TILE_PRESETS)) {
    const opts = {
      attribution: preset.attribution,
      minZoom,
      maxZoom: Math.min(maxZoom, preset.maxZoom || 19)
    }
    if (preset.subdomains) {
      opts.subdomains = preset.subdomains
    }
    if (preset.refUrl) {
      const base = L.tileLayer(preset.url, opts)
      const ref = L.tileLayer(preset.refUrl, {
        minZoom,
        maxZoom: opts.maxZoom,
        pane: 'tilePane'
      })
      layers[key] = {
        label: preset.label,
        layer: L.layerGroup([base, ref])
      }
    } else {
      layers[key] = {
        label: preset.label,
        layer: L.tileLayer(preset.url, opts)
      }
    }
  }

  if (config.customTileUrl && config.customTileUrl.trim()) {
    const url = config.customTileUrl.trim()
    const attribution = config.customTileAttribution || ''
    layers.custom = {
      label: 'Custom XYZ',
      layer: L.tileLayer(url, { attribution, minZoom, maxZoom })
    }
    if (config.wmsLayers && config.wmsLayers.trim()) {
      layers.wms = {
        label: 'Custom WMS',
        layer: L.tileLayer.wms(url, {
          layers: config.wmsLayers.trim(),
          format: 'image/png',
          transparent: false,
          attribution,
          minZoom,
          maxZoom
        })
      }
    }
  }

  return layers
}

export function resolveBaseLayerKey (requestedKey, isDarkTheme, availableLayers) {
  if (!requestedKey || requestedKey === 'auto') {
    const preferred = isDarkTheme ? 'esri-dark' : 'osm'
    return availableLayers[preferred] ? preferred : 'osm'
  }
  const aliased = LEGACY_ALIASES[requestedKey] || requestedKey
  if (availableLayers[aliased]) {
    return aliased
  }
  // Support matching by display label (case-insensitive)
  const lower = String(requestedKey).toLowerCase()
  for (const [key, entry] of Object.entries(availableLayers)) {
    if (entry.label.toLowerCase() === lower || key.toLowerCase() === lower) {
      return key
    }
  }
  return availableLayers.osm ? 'osm' : Object.keys(availableLayers)[0]
}
