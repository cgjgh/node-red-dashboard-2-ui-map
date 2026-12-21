'use strict'

const SHAPE_TYPES = new Set(['circle', 'polygon', 'polyline', 'rectangle', 'geojson'])
const ICON_SHAPES = new Set(['pin', 'circle', 'arrow', 'square', 'diamond'])

/**
 * Parse a finite number from a number or numeric string.
 * @param {*} value
 * @returns {number|null}
 */
function toFiniteNumber (value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value)
    return Number.isFinite(num) ? num : null
  }
  return null
}

/**
 * Create the initial authoritative map state from node config.
 * @param {object} config
 * @returns {object}
 */
function createInitialState (config = {}) {
  const lat = toFiniteNumber(config.lat)
  const lng = toFiniteNumber(config.lng)
  const zoom = toFiniteNumber(config.zoom)
  const maxTrackPoints = toFiniteNumber(config.maxTrackPoints)

  return {
    markers: {},
    shapes: {},
    tracks: {},
    heatmap: [],
    view: {
      lat: lat !== null && lat >= -90 && lat <= 90 ? lat : 37.7749,
      lng: lng !== null && lng >= -180 && lng <= 180 ? lng : -122.4194,
      zoom: zoom !== null ? Math.max(0, Math.min(22, zoom)) : 12
    },
    baseLayer: typeof config.baseLayer === 'string' && config.baseLayer.trim()
      ? config.baseLayer.trim()
      : 'auto',
    maxTrackPoints: maxTrackPoints !== null && maxTrackPoints > 0
      ? Math.floor(maxTrackPoints)
      : 100
  }
}

/**
 * Strip dangerous tags, inline event handlers, and javascript: URIs from HTML strings.
 * @param {*} input
 * @returns {string}
 */
function sanitizeHtml (input) {
  if (input === null || input === undefined) return ''
  let str = String(input)

  // Remove script, iframe, object, embed, style tags and their contents (for script/iframe/style)
  str = str.replace(/<\s*(script|iframe|style|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  str = str.replace(/<\s*(script|iframe|style|object|embed)[^>]*\/?\s*>/gi, '')

  // Remove inline event handlers (on*="...", on*='...', on*=value)
  str = str.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')

  // Neutralize javascript: / vbscript: URIs in href, src, action, formaction, xlink:href
  str = str.replace(
    /(\s(?:href|src|action|formaction|xlink:href)\s*=\s*)(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|(?:javascript|vbscript):[^\s>]+)/gi,
    '$1"about:blank"'
  )

  return str
}

/**
 * Normalize a coordinate object accepting { lat, lng } or { lat, lon } or [lat, lng].
 * Returns { lat, lng } or null if invalid/out-of-range.
 * @param {*} obj
 * @returns {{lat: number, lng: number}|null}
 */
function normalizeLatLng (obj) {
  if (!obj) return null
  let latRaw
  let lngRaw
  if (Array.isArray(obj) && obj.length >= 2) {
    latRaw = obj[0]
    lngRaw = obj[1]
  } else if (typeof obj === 'object') {
    latRaw = obj.lat
    lngRaw = obj.lng !== undefined ? obj.lng : obj.lon
  } else {
    return null
  }

  const lat = toFiniteNumber(latRaw)
  const lng = toFiniteNumber(lngRaw)
  if (lat === null || lng === null) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

/**
 * Normalize a single or nested array of coordinates (for polylines/polygons/rectangles).
 * @param {*} points
 * @returns {Array|null}
 */
function normalizePoints (points) {
  if (!Array.isArray(points) || points.length === 0) return null
  // Handle polygon with rings (array of arrays of points)
  const first = points[0]
  if (Array.isArray(first) && first.length > 0 && (Array.isArray(first[0]) || (typeof first[0] === 'object' && first[0] !== null))) {
    const rings = points.map((ring) => normalizePoints(ring)).filter(Boolean)
    return rings.length > 0 ? rings : null
  }
  const out = []
  for (const pt of points) {
    const norm = normalizeLatLng(pt)
    if (norm) out.push([norm.lat, norm.lng])
  }
  return out.length > 0 ? out : null
}

function nextAutoId (mapObj, prefix, counterRef) {
  let id
  do {
    counterRef.value += 1
    id = `${prefix}-${counterRef.value}`
  } while (Object.prototype.hasOwnProperty.call(mapObj, id))
  return id
}

function formatTextField (val, allowRawHtml) {
  if (val === undefined || val === null) return undefined
  return allowRawHtml ? String(val) : sanitizeHtml(val)
}

function sanitizeHeatmap (points) {
  if (!Array.isArray(points)) return []
  const result = []
  for (const item of points) {
    if (Array.isArray(item) && item.length >= 2) {
      const coord = normalizeLatLng(item)
      if (!coord) continue
      const intensityRaw = item.length >= 3 ? toFiniteNumber(item[2]) : 1
      const intensity = intensityRaw !== null && intensityRaw >= 0 ? intensityRaw : 1
      result.push([coord.lat, coord.lng, intensity])
    } else if (item && typeof item === 'object') {
      const coord = normalizeLatLng(item)
      if (!coord) continue
      const intensityRaw = toFiniteNumber(item.intensity !== undefined ? item.intensity : item.weight)
      const intensity = intensityRaw !== null && intensityRaw >= 0 ? intensityRaw : 1
      result.push([coord.lat, coord.lng, intensity])
    }
  }
  return result
}

function buildMarker (name, item, options) {
  const coord = normalizeLatLng(item)
  if (!coord) return null

  const shape = typeof item.iconShape === 'string' && ICON_SHAPES.has(item.iconShape)
    ? item.iconShape
    : 'pin'
  const bearing = toFiniteNumber(item.bearing !== undefined ? item.bearing : item.heading)

  const marker = {
    name,
    lat: coord.lat,
    lng: coord.lng,
    layer: typeof item.layer === 'string' && item.layer.trim() ? item.layer.trim() : 'Default',
    iconShape: shape,
    iconColor: typeof item.iconColor === 'string' && item.iconColor.trim()
      ? item.iconColor.trim()
      : (typeof item.color === 'string' && item.color.trim() ? item.color.trim() : '#2196F3'),
    textColor: typeof item.textColor === 'string' && item.textColor.trim()
      ? item.textColor.trim()
      : '#ffffff',
    pulse: Boolean(item.pulse),
    draggable: Boolean(item.draggable),
    bearing: bearing !== null ? ((bearing % 360) + 360) % 360 : 0
  }

  if (typeof item.mdiIcon === 'string' && item.mdiIcon.trim()) {
    marker.mdiIcon = item.mdiIcon.trim()
  } else if (typeof item.icon === 'string' && item.icon.trim()) {
    marker.mdiIcon = item.icon.trim()
  }

  const popup = formatTextField(item.popup, options.allowRawHtml)
  if (popup !== undefined) marker.popup = popup

  const tooltip = formatTextField(item.tooltip, options.allowRawHtml)
  if (tooltip !== undefined) marker.tooltip = tooltip

  if (item.data !== undefined) {
    marker.data = item.data
  }
  if (item.track !== undefined) {
    marker.track = Boolean(item.track)
  }
  if (typeof item.trackColor === 'string' && item.trackColor.trim()) {
    marker.trackColor = item.trackColor.trim()
  }

  return marker
}

function buildShape (name, item, options) {
  const type = String(item.type).toLowerCase()
  const layer = typeof item.layer === 'string' && item.layer.trim() ? item.layer.trim() : 'Default'
  const base = {
    name,
    type,
    layer
  }

  if (item.color !== undefined) base.color = String(item.color)
  if (item.fillColor !== undefined) base.fillColor = String(item.fillColor)
  const fillOpacity = toFiniteNumber(item.fillOpacity)
  if (fillOpacity !== null) base.fillOpacity = Math.max(0, Math.min(1, fillOpacity))
  const weight = toFiniteNumber(item.weight)
  if (weight !== null) base.weight = Math.max(0, weight)
  const opacity = toFiniteNumber(item.opacity)
  if (opacity !== null) base.opacity = Math.max(0, Math.min(1, opacity))
  if (typeof item.dashArray === 'string') base.dashArray = item.dashArray

  const popup = formatTextField(item.popup, options.allowRawHtml)
  if (popup !== undefined) base.popup = popup
  const tooltip = formatTextField(item.tooltip, options.allowRawHtml)
  if (tooltip !== undefined) base.tooltip = tooltip
  if (item.data !== undefined) base.data = item.data

  if (type === 'circle') {
    const coord = normalizeLatLng(item)
    const radius = toFiniteNumber(item.radius)
    if (!coord || radius === null || radius < 0) return null
    base.lat = coord.lat
    base.lng = coord.lng
    base.radius = radius
    return base
  }

  if (type === 'polygon' || type === 'polyline') {
    const rawPts = item.points || item.latlngs || item.coordinates
    const pts = normalizePoints(rawPts)
    if (!pts || (type === 'polygon' && !Array.isArray(pts[0][0]) && pts.length < 3)) return null
    if (type === 'polyline' && !Array.isArray(pts[0][0]) && pts.length < 2) return null
    base.points = pts
    return base
  }

  if (type === 'rectangle') {
    const rawBounds = item.bounds || item.points || item.latlngs
    const pts = normalizePoints(rawBounds)
    if (!pts || pts.length < 2) return null
    base.bounds = [pts[0], pts[1]]
    return base
  }

  if (type === 'geojson') {
    const geojson = item.geojson || item.geometry || item.feature || item.data
    if (!geojson || typeof geojson !== 'object') return null
    base.geojson = geojson
    return base
  }

  return null
}

/**
 * Apply a Node-RED message to map state in place and return delta ops & transient commands.
 * @param {object} state
 * @param {object} msg
 * @param {object} [options]
 * @returns {{changed: boolean, ops: Array<object>, transientCommands: Array<object>, summary: object}}
 */
function applyMessage (state, msg, options = {}) {
  const opts = {
    autoTrack: Boolean(options.autoTrack),
    allowRawHtml: Boolean(options.allowRawHtml),
    maxTrackPoints: toFiniteNumber(options.maxTrackPoints) || state.maxTrackPoints || 100
  }
  const maxTrackPoints = Math.max(1, Math.floor(opts.maxTrackPoints))
  state.maxTrackPoints = maxTrackPoints

  const ops = []
  const transientCommands = []
  let changed = false
  const autoCounter = { value: Object.keys(state.markers).length + Object.keys(state.shapes).length }

  const handleCommand = (cmdObj) => {
    const cmd = typeof cmdObj.command === 'string' ? cmdObj.command : ''
    switch (cmd) {
      case 'delete': {
        const name = cmdObj.name || cmdObj.id
        if (!name) return
        let deleted = false
        if (Object.prototype.hasOwnProperty.call(state.markers, name)) {
          delete state.markers[name]
          deleted = true
        }
        if (Object.prototype.hasOwnProperty.call(state.shapes, name)) {
          delete state.shapes[name]
          deleted = true
        }
        if (cmdObj.keepTrack !== true && Object.prototype.hasOwnProperty.call(state.tracks, name)) {
          delete state.tracks[name]
          deleted = true
        }
        if (deleted) {
          changed = true
          ops.push({ op: 'delete', name, keepTrack: Boolean(cmdObj.keepTrack) })
        }
        break
      }
      case 'clear': {
        const targetLayer = typeof cmdObj.layer === 'string' && cmdObj.layer.trim()
          ? cmdObj.layer.trim()
          : null
        if (targetLayer) {
          const removedNames = []
          for (const [k, m] of Object.entries(state.markers)) {
            if (m.layer === targetLayer) {
              delete state.markers[k]
              removedNames.push(k)
              if (state.tracks[k]) delete state.tracks[k]
            }
          }
          for (const [k, s] of Object.entries(state.shapes)) {
            if (s.layer === targetLayer) {
              delete state.shapes[k]
              removedNames.push(k)
            }
          }
          if (removedNames.length > 0) {
            changed = true
            ops.push({ op: 'clear', layer: targetLayer })
          }
        } else {
          state.markers = {}
          state.shapes = {}
          state.tracks = {}
          state.heatmap = []
          changed = true
          ops.push({ op: 'clear' })
        }
        break
      }
      case 'clearTracks': {
        const name = cmdObj.name || cmdObj.id
        if (name) {
          if (Object.prototype.hasOwnProperty.call(state.tracks, name)) {
            delete state.tracks[name]
            changed = true
            ops.push({ op: 'clearTracks', name })
          }
        } else {
          state.tracks = {}
          changed = true
          ops.push({ op: 'clearTracks' })
        }
        break
      }
      case 'flyTo':
      case 'pan': {
        const coord = normalizeLatLng(cmdObj)
        if (!coord) return
        const zoom = toFiniteNumber(cmdObj.zoom)
        const nextView = {
          lat: coord.lat,
          lng: coord.lng,
          zoom: zoom !== null ? Math.max(0, Math.min(22, zoom)) : state.view.zoom
        }
        state.view = nextView
        changed = true
        ops.push({
          op: cmd,
          view: nextView,
          animate: cmdObj.animate !== false,
          duration: toFiniteNumber(cmdObj.duration)
        })
        break
      }
      case 'setLayer': {
        const layer = typeof cmdObj.layer === 'string' && cmdObj.layer.trim()
          ? cmdObj.layer.trim()
          : (typeof cmdObj.baseLayer === 'string' && cmdObj.baseLayer.trim() ? cmdObj.baseLayer.trim() : null)
        if (!layer) return
        state.baseLayer = layer
        changed = true
        ops.push({ op: 'setLayer', baseLayer: layer })
        break
      }
      case 'setHeatmap': {
        const pts = sanitizeHeatmap(cmdObj.points || cmdObj.data || cmdObj.heatmap || [])
        state.heatmap = pts
        changed = true
        const hmOp = { op: 'setHeatmap', points: pts }
        if (toFiniteNumber(cmdObj.radius) !== null) hmOp.radius = toFiniteNumber(cmdObj.radius)
        if (toFiniteNumber(cmdObj.blur) !== null) hmOp.blur = toFiniteNumber(cmdObj.blur)
        if (toFiniteNumber(cmdObj.max) !== null) hmOp.max = toFiniteNumber(cmdObj.max)
        ops.push(hmOp)
        break
      }
      case 'fitBounds': {
        const padding = toFiniteNumber(cmdObj.padding)
        transientCommands.push({
          command: 'fitBounds',
          layer: typeof cmdObj.layer === 'string' && cmdObj.layer.trim() ? cmdObj.layer.trim() : null,
          padding: padding !== null ? Math.max(0, padding) : 32
        })
        break
      }
      default:
        break
    }
  }

  const handleItem = (item) => {
    if (!item || typeof item !== 'object') return

    if (typeof item.command === 'string' && item.command.trim()) {
      handleCommand(item)
      return
    }

    const rawName = item.name !== undefined && item.name !== null && String(item.name).trim() !== ''
      ? String(item.name).trim()
      : (item.id !== undefined && item.id !== null && String(item.id).trim() !== '' ? String(item.id).trim() : null)

    if (item.deleted === true) {
      if (!rawName) return
      handleCommand({ command: 'delete', name: rawName, keepTrack: item.keepTrack })
      return
    }

    const itemType = typeof item.type === 'string' ? item.type.toLowerCase() : 'marker'

    if (SHAPE_TYPES.has(itemType)) {
      const name = rawName || nextAutoId(state.shapes, itemType, autoCounter)
      const shape = buildShape(name, item, opts)
      if (!shape) return
      state.shapes[name] = shape
      changed = true
      ops.push({ op: 'shape', shape })
      return
    }

    if (itemType === 'marker') {
      const name = rawName || nextAutoId(state.markers, 'marker', autoCounter)
      const marker = buildMarker(name, item, opts)
      if (!marker) return
      state.markers[name] = marker
      changed = true

      const shouldTrack = item.track === true || (opts.autoTrack && item.track !== false)
      let trackUpdate = null
      if (shouldTrack) {
        const existing = Array.isArray(state.tracks[name]) ? state.tracks[name] : []
        const last = existing.length > 0 ? existing[existing.length - 1] : null
        if (!last || last[0] !== marker.lat || last[1] !== marker.lng) {
          existing.push([marker.lat, marker.lng])
          while (existing.length > maxTrackPoints) {
            existing.shift()
          }
          state.tracks[name] = existing
          trackUpdate = {
            name,
            layer: marker.layer,
            color: marker.trackColor || marker.iconColor,
            points: existing.slice()
          }
        }
      }

      const op = { op: 'marker', marker }
      if (trackUpdate) {
        op.track = trackUpdate
      }
      ops.push(op)
    }
  }

  if (!msg || typeof msg !== 'object') {
    return { changed: false, ops, transientCommands, summary: getSummary(state) }
  }

  // Support top-level msg.command convenience
  if (typeof msg.command === 'string' && msg.command.trim()) {
    const cmdPayload = (msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload))
      ? Object.assign({}, msg.payload, { command: msg.command })
      : { command: msg.command }
    handleCommand(cmdPayload)
    return { changed, ops, transientCommands, summary: getSummary(state) }
  }

  const payload = msg.payload
  if (Array.isArray(payload)) {
    for (const item of payload) {
      handleItem(item)
    }
  } else if (payload && typeof payload === 'object') {
    handleItem(payload)
  }

  return { changed, ops, transientCommands, summary: getSummary(state) }
}

function getSummary (state) {
  return {
    markers: Object.keys(state.markers).length,
    shapes: Object.keys(state.shapes).length,
    tracks: Object.keys(state.tracks).length,
    heatmap: Array.isArray(state.heatmap) ? state.heatmap.length : 0
  }
}

module.exports = {
  createInitialState,
  sanitizeHtml,
  normalizeLatLng,
  applyMessage,
  getSummary
}
