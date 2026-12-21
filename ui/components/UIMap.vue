<template>
  <div
    ref="wrapper"
    class="ui-map-container"
    :class="[{ 'ui-map-disabled': isDisabled }, props.className]"
  >
    <div v-if="effectiveLabel" class="ui-map-header">
      <span class="ui-map-title">{{ effectiveLabel }}</span>
      <span class="ui-map-counts">{{ markerCount }} marker{{ markerCount === 1 ? '' : 's' }}</span>
    </div>

    <div ref="mapViewport" class="ui-map-viewport">
      <div ref="mapEl" class="ui-map-canvas" />

      <!-- Floating HUD: Fit / Draw controls -->
      <div v-if="effectiveShowFitButton || effectiveEnableDraw" class="ui-map-hud-right">
        <button
          v-if="effectiveShowFitButton"
          type="button"
          class="ui-map-hud-btn"
          title="Fit all overlays"
          @click.stop="fitBounds(null, 36)"
        >
          Fit
        </button>

        <div v-if="effectiveEnableDraw" class="ui-map-draw-bar">
          <button
            type="button"
            class="ui-map-hud-btn"
            :class="{ active: drawMode === 'marker' }"
            title="Drop marker"
            @click.stop="toggleDrawMode('marker')"
          >
            Pin
          </button>
          <button
            type="button"
            class="ui-map-hud-btn"
            :class="{ active: drawMode === 'polyline' }"
            title="Draw polyline (double-click or Finish)"
            @click.stop="toggleDrawMode('polyline')"
          >
            Line
          </button>
          <button
            type="button"
            class="ui-map-hud-btn"
            :class="{ active: drawMode === 'polygon' }"
            title="Draw polygon (double-click or Finish)"
            @click.stop="toggleDrawMode('polygon')"
          >
            Poly
          </button>
          <button
            type="button"
            class="ui-map-hud-btn"
            :class="{ active: drawMode === 'circle' }"
            title="Draw circle (click center, then edge)"
            @click.stop="toggleDrawMode('circle')"
          >
            Circle
          </button>
          <button
            v-if="drawMode && drawPoints.length >= (drawMode === 'polygon' ? 3 : 2)"
            type="button"
            class="ui-map-hud-btn finish"
            title="Finish drawing"
            @click.stop="finishDraw()"
          >
            Done
          </button>
          <button
            v-if="drawMode"
            type="button"
            class="ui-map-hud-btn cancel"
            title="Cancel drawing"
            @click.stop="cancelDraw()"
          >
            Cancel
          </button>
        </div>
      </div>

      <!-- Draw mode status banner -->
      <div v-if="drawMode" class="ui-map-draw-hint">
        {{ drawHintText }}
      </div>

      <!-- Live cursor coordinates -->
      <div v-if="effectiveShowCoords && cursorCoords" class="ui-map-coords">
        {{ cursorCoords.lat.toFixed(5) }}, {{ cursorCoords.lng.toFixed(5) }}
      </div>
    </div>
  </div>
</template>

<script>
import { mapState } from 'vuex'
import L from '../utils/leafletSetup'
import { createBaseLayers, resolveBaseLayerKey } from '../utils/tilePresets'
import { createMarkerIcon } from '../utils/markerIcons'
import { createHeatmapLayer } from '../utils/heatmapLayer'

function parseRgbLuminance (bg) {
  if (!bg) return null
  const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (!match) return null
  const alpha = match[4] !== undefined ? Number(match[4]) : 1
  if (alpha === 0) return null
  const r = Number(match[1]) / 255
  const g = Number(match[2]) / 255
  const b = Number(match[3]) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export default {
  name: 'UIMap',
  inject: ['$socket', '$dataTracker'],
  props: {
    id: { type: String, required: true },
    props: { type: Object, default: () => ({}) },
    state: { type: Object, default: () => ({}) }
  },
  data () {
    return {
      isDarkTheme: false,
      cursorCoords: null,
      markerCount: 0,
      dynamicProps: {},
      drawMode: null,
      drawPoints: [],
      drawCounter: 0,
      activeBaseKey: null
    }
  },
  computed: {
    ...mapState('data', ['messages']),
    isDisabled () {
      return this.state?.enabled === false
    },
    effectiveLabel () {
      return this.getProp('label', '')
    },
    effectiveBaseLayer () {
      return this.getProp('baseLayer', 'auto')
    },
    effectiveCluster () {
      return Boolean(this.getProp('cluster', false))
    },
    effectiveShowLayerControl () {
      return this.getProp('showLayerControl', true) !== false
    },
    effectiveShowScale () {
      return this.getProp('showScale', true) !== false
    },
    effectiveShowCoords () {
      return this.getProp('showCoords', true) !== false
    },
    effectiveShowFitButton () {
      return this.getProp('showFitButton', true) !== false
    },
    effectiveEnableDraw () {
      return Boolean(this.getProp('enableDraw', false))
    },
    drawHintText () {
      if (this.drawMode === 'marker') return 'Click the map to place a marker'
      if (this.drawMode === 'circle') {
        return this.drawPoints.length === 0
          ? 'Click to set circle center'
          : 'Click again to set circle radius'
      }
      if (this.drawMode === 'polyline') {
        return `Click to add line vertices (${this.drawPoints.length} added) — click Done when ready`
      }
      if (this.drawMode === 'polygon') {
        return `Click to add polygon vertices (${this.drawPoints.length} added) — min 3, click Done`
      }
      return ''
    }
  },
  watch: {
    effectiveCluster () {
      this.rebuildOverlays()
    },
    effectiveShowLayerControl () {
      this.rebuildLayerControl()
    },
    effectiveShowScale () {
      this.rebuildScaleControl()
    }
  },
  created () {
    // Non-reactive Leaflet references (avoids Vue proxy wrapping Leaflet internals)
    this._map = null
    this._baseLayers = {}
    this._overlayGroups = {}
    this._markers = new Map()
    this._markerMeta = new Map()
    this._shapes = new Map()
    this._shapeMeta = new Map()
    this._tracks = new Map()
    this._trackMeta = new Map()
    this._heatmapLayer = null
    this._heatmapPoints = []
    this._layerControl = null
    this._scaleControl = null
    this._resizeObserver = null
    this._themeObserver = null
    this._drawPreviewLayer = null
    this._pendingState = null

    if (typeof this.$dataTracker === 'function') {
      this.$dataTracker(this.id, this.onInput, this.onLoad, this.onDynamicProperties)
    }
  },
  mounted () {
    this.detectTheme()
    this.initMap()

    // Apply any state already present in Vuex datastore or received before mount
    if (this._pendingState) {
      this.applySnapshot(this._pendingState)
      this._pendingState = null
    } else if (this.messages && this.messages[this.id]?.payload) {
      this.applySnapshot(this.messages[this.id].payload)
    }

    // Watch container resizes so tiles never render grey after sidebar/tab transitions
    if (typeof ResizeObserver !== 'undefined' && this.$refs.mapViewport) {
      this._resizeObserver = new ResizeObserver(() => {
        if (this._map) {
          this._map.invalidateSize({ animate: false })
        }
      })
      this._resizeObserver.observe(this.$refs.mapViewport)
    }

    // Watch root class/style changes to auto-switch Light/Dark Carto tiles
    if (typeof MutationObserver !== 'undefined') {
      this._themeObserver = new MutationObserver(() => {
        const prev = this.isDarkTheme
        this.detectTheme()
        if (prev !== this.isDarkTheme && this.effectiveBaseLayer === 'auto') {
          this.setBaseLayer('auto')
        }
      })
      this._themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
      if (document.body) {
        this._themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] })
      }
    }

    // Ensure proper size once layout settles
    this.$nextTick(() => {
      setTimeout(() => {
        if (this._map) this._map.invalidateSize({ animate: false })
      }, 150)
    })
  },
  beforeUnmount () {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect()
      this._resizeObserver = null
    }
    if (this._themeObserver) {
      this._themeObserver.disconnect()
      this._themeObserver = null
    }
    if (this._map) {
      this._map.remove()
      this._map = null
    }
  },
  methods: {
    getProp (key, fallback) {
      if (Object.prototype.hasOwnProperty.call(this.dynamicProps, key) && this.dynamicProps[key] !== undefined) {
        return this.dynamicProps[key]
      }
      if (this.state && Object.prototype.hasOwnProperty.call(this.state, key) && this.state[key] !== undefined) {
        return this.state[key]
      }
      if (this.props && Object.prototype.hasOwnProperty.call(this.props, key) && this.props[key] !== undefined) {
        return this.props[key]
      }
      return fallback
    },

    detectTheme () {
      try {
        let el = this.$refs.wrapper || document.body
        while (el) {
          const lum = parseRgbLuminance(window.getComputedStyle(el).backgroundColor)
          if (lum !== null) {
            this.isDarkTheme = lum < 0.45
            return
          }
          el = el.parentElement
        }
      } catch (_err) {
        // Ignore computed style failures in unusual DOM environments
      }
      this.isDarkTheme = false
    },

    initMap () {
      if (!this.$refs.mapEl || this._map) return
      const lat = Number(this.props.lat)
      const lng = Number(this.props.lng)
      const zoom = Number(this.props.zoom)
      const minZoom = Number(this.props.minZoom) || 1
      const maxZoom = Number(this.props.maxZoom) || 19

      this._map = L.map(this.$refs.mapEl, {
        center: [
          Number.isFinite(lat) ? lat : 37.7749,
          Number.isFinite(lng) ? lng : -122.4194
        ],
        zoom: Number.isFinite(zoom) ? zoom : 12,
        minZoom,
        maxZoom,
        zoomControl: true
      })

      this._baseLayers = createBaseLayers(L, {
        minZoom,
        maxZoom,
        customTileUrl: this.getProp('customTileUrl', ''),
        customTileAttribution: this.getProp('customTileAttribution', ''),
        wmsLayers: this.getProp('wmsLayers', '')
      })

      this.setBaseLayer(this.effectiveBaseLayer, false)

      this._heatmapLayer = createHeatmapLayer(L, [], { radius: 26, blur: 18, max: 1.0 })

      this.rebuildScaleControl()
      this.rebuildLayerControl()

      this._map.on('mousemove', (e) => {
        if (this.effectiveShowCoords && e.latlng) {
          this.cursorCoords = { lat: e.latlng.lat, lng: e.latlng.lng }
        }
        if (this.drawMode && this.drawPoints.length > 0 && e.latlng) {
          this.updateDrawPreview(e.latlng)
        }
      })

      this._map.on('mouseout', () => {
        this.cursorCoords = null
      })

      this._map.on('click', (e) => {
        if (this.isDisabled) return
        if (this.drawMode) {
          this.handleDrawClick(e.latlng)
          return
        }
        if (this.props.emitMapClick !== false) {
          this.emitEvent('click', {
            lat: Number(e.latlng.lat.toFixed(6)),
            lng: Number(e.latlng.lng.toFixed(6))
          })
        }
      })

      this._map.on('dblclick', (e) => {
        if (this.drawMode === 'polyline' || this.drawMode === 'polygon') {
          L.DomEvent.stopPropagation(e)
          this.finishDraw()
        }
      })

      this._map.on('moveend zoomend', () => {
        if (this.props.emitViewChange) {
          const center = this._map.getCenter()
          const b = this._map.getBounds()
          this.emitEvent('view', {
            lat: Number(center.lat.toFixed(6)),
            lng: Number(center.lng.toFixed(6)),
            zoom: this._map.getZoom(),
            bounds: {
              north: Number(b.getNorth().toFixed(6)),
              south: Number(b.getSouth().toFixed(6)),
              east: Number(b.getEast().toFixed(6)),
              west: Number(b.getWest().toFixed(6))
            }
          })
        }
      })

      this._map.on('baselayerchange', (e) => {
        for (const [key, entry] of Object.entries(this._baseLayers)) {
          if (entry.layer === e.layer) {
            this.activeBaseKey = key
            this.emitEvent('layer-change', { baseLayer: key, label: entry.label })
            break
          }
        }
      })
    },

    setBaseLayer (requestedKey, notify = false) {
      if (!this._map || !this._baseLayers) return
      const resolved = resolveBaseLayerKey(requestedKey, this.isDarkTheme, this._baseLayers)
      if (resolved === this.activeBaseKey && this._map.hasLayer(this._baseLayers[resolved].layer)) {
        return
      }
      for (const entry of Object.values(this._baseLayers)) {
        if (this._map.hasLayer(entry.layer)) {
          this._map.removeLayer(entry.layer)
        }
      }
      const next = this._baseLayers[resolved]
      if (next) {
        next.layer.addTo(this._map)
        this.activeBaseKey = resolved
        if (notify) {
          this.emitEvent('layer-change', { baseLayer: resolved, label: next.label })
        }
      }
    },

    rebuildScaleControl () {
      if (!this._map) return
      if (this._scaleControl) {
        this._map.removeControl(this._scaleControl)
        this._scaleControl = null
      }
      if (this.effectiveShowScale) {
        this._scaleControl = L.control.scale({ imperial: true, metric: true }).addTo(this._map)
      }
    },

    rebuildLayerControl () {
      if (!this._map) return
      if (this._layerControl) {
        this._map.removeControl(this._layerControl)
        this._layerControl = null
      }
      if (!this.effectiveShowLayerControl) return

      const baseMap = {}
      for (const entry of Object.values(this._baseLayers)) {
        baseMap[entry.label] = entry.layer
      }
      const overlays = {}
      for (const [layerName, group] of Object.entries(this._overlayGroups)) {
        overlays[layerName] = group
      }
      if (this._heatmapLayer && this._heatmapPoints.length > 0) {
        overlays.Heatmap = this._heatmapLayer
      }
      this._layerControl = L.control.layers(baseMap, overlays, { position: 'topleft', collapsed: true }).addTo(this._map)
    },

    ensureOverlayGroup (layerName) {
      const name = layerName || 'Default'
      if (!this._overlayGroups[name]) {
        const useCluster = this.effectiveCluster && typeof L.markerClusterGroup === 'function'
        const group = useCluster ? L.markerClusterGroup({ showCoverageOnHover: false }) : L.layerGroup()
        this._overlayGroups[name] = group
        group.addTo(this._map)
        this.rebuildLayerControl()
      }
      return this._overlayGroups[name]
    },

    rebuildOverlays () {
      if (!this._map) return
      const markers = Array.from(this._markerMeta.values())
      const shapes = Array.from(this._shapeMeta.values())
      const tracks = Array.from(this._trackMeta.values())
      this.clearAllLayers()
      for (const m of markers) this.upsertMarker(m)
      for (const s of shapes) this.upsertShape(s)
      for (const t of tracks) this.upsertTrack(t)
      this.markerCount = this._markers.size
    },

    clearAllLayers (targetLayer = null) {
      if (!this._map) return
      if (targetLayer) {
        for (const [name, meta] of Array.from(this._markerMeta.entries())) {
          if (meta.layer === targetLayer) {
            this.removeItem(name, false)
          }
        }
        for (const [name, meta] of Array.from(this._shapeMeta.entries())) {
          if (meta.layer === targetLayer) {
            this.removeItem(name, true)
          }
        }
        if (this._overlayGroups[targetLayer]) {
          this._map.removeLayer(this._overlayGroups[targetLayer])
          delete this._overlayGroups[targetLayer]
          this.rebuildLayerControl()
        }
        this.markerCount = this._markers.size
        return
      }

      for (const group of Object.values(this._overlayGroups)) {
        group.clearLayers()
        this._map.removeLayer(group)
      }
      this._overlayGroups = {}
      this._markers.clear()
      this._markerMeta.clear()
      this._shapes.clear()
      this._shapeMeta.clear()
      this._tracks.clear()
      this._trackMeta.clear()
      this._heatmapPoints = []
      if (this._heatmapLayer) {
        this._heatmapLayer.setLatLngs([])
        if (this._map.hasLayer(this._heatmapLayer)) {
          this._map.removeLayer(this._heatmapLayer)
        }
      }
      this.markerCount = 0
      this.rebuildLayerControl()
    },

    onLoad (msg) {
      if (msg && msg.payload && typeof msg.payload === 'object') {
        if (!this._map) {
          this._pendingState = msg.payload
        } else {
          this.applySnapshot(msg.payload)
        }
      }
    },

    onDynamicProperties (msg) {
      const updates = msg?.ui_update
      if (!updates || typeof updates !== 'object') return
      const next = Object.assign({}, this.dynamicProps)
      for (const [k, v] of Object.entries(updates)) {
        if (v !== undefined) next[k] = v
      }
      this.dynamicProps = next
      if (updates.baseLayer !== undefined && this._map) {
        this.setBaseLayer(updates.baseLayer, false)
      }
    },

    onInput (msg) {
      if (!msg || typeof msg !== 'object') return
      if (msg.ui_update) {
        this.onDynamicProperties(msg)
      }
      if (!this._map) return

      if (msg._uiMap && Array.isArray(msg._uiMap.ops)) {
        this.applyOps(msg._uiMap.ops)
        if (Array.isArray(msg._uiMap.transientCommands)) {
          this.runTransientCommands(msg._uiMap.transientCommands)
        }
      } else if (msg.payload && typeof msg.payload === 'object' && msg.payload.markers && msg.payload.shapes && msg.payload.view) {
        // Full snapshot fallback (e.g. direct store sync)
        this.applySnapshot(msg.payload)
      }
    },

    applySnapshot (snapshot) {
      if (!this._map || !snapshot || typeof snapshot !== 'object') return
      this.clearAllLayers()

      if (snapshot.baseLayer) {
        this.setBaseLayer(snapshot.baseLayer, false)
      }
      if (snapshot.view && Number.isFinite(Number(snapshot.view.lat)) && Number.isFinite(Number(snapshot.view.lng))) {
        this._map.setView(
          [Number(snapshot.view.lat), Number(snapshot.view.lng)],
          Number.isFinite(Number(snapshot.view.zoom)) ? Number(snapshot.view.zoom) : this._map.getZoom(),
          { animate: false }
        )
      }
      if (snapshot.markers && typeof snapshot.markers === 'object') {
        for (const marker of Object.values(snapshot.markers)) {
          this.upsertMarker(marker)
        }
      }
      if (snapshot.shapes && typeof snapshot.shapes === 'object') {
        for (const shape of Object.values(snapshot.shapes)) {
          this.upsertShape(shape)
        }
      }
      if (snapshot.tracks && typeof snapshot.tracks === 'object') {
        for (const [name, pts] of Object.entries(snapshot.tracks)) {
          const meta = this._markerMeta.get(name)
          this.upsertTrack({
            name,
            layer: meta?.layer || 'Default',
            color: meta?.trackColor || meta?.iconColor || '#2196F3',
            points: pts
          })
        }
      }
      if (Array.isArray(snapshot.heatmap) && snapshot.heatmap.length > 0) {
        this.applyHeatmap(snapshot.heatmap)
      }
      this.markerCount = this._markers.size
    },

    applyOps (ops) {
      for (const op of ops) {
        if (!op || !op.op) continue
        switch (op.op) {
          case 'marker':
            this.upsertMarker(op.marker)
            if (op.track) this.upsertTrack(op.track)
            break
          case 'shape':
            this.upsertShape(op.shape)
            break
          case 'delete':
            this.removeItem(op.name, op.keepTrack)
            break
          case 'clear':
            this.clearAllLayers(op.layer || null)
            break
          case 'clearTracks':
            this.clearTracks(op.name || null)
            break
          case 'flyTo':
            if (op.view) {
              const flyOpts = { animate: op.animate !== false }
              if (Number.isFinite(Number(op.duration)) && Number(op.duration) > 0) {
                flyOpts.duration = Number(op.duration)
              }
              this._map.flyTo([op.view.lat, op.view.lng], op.view.zoom, flyOpts)
            }
            break
          case 'pan':
            if (op.view) {
              this._map.panTo([op.view.lat, op.view.lng], { animate: op.animate !== false })
              if (Number.isFinite(Number(op.view.zoom)) && op.view.zoom !== this._map.getZoom()) {
                this._map.setZoom(op.view.zoom)
              }
            }
            break
          case 'setLayer':
            if (op.baseLayer) this.setBaseLayer(op.baseLayer, false)
            break
          case 'setHeatmap': {
            const hmOpts = {}
            if (op.radius !== undefined) hmOpts.radius = op.radius
            if (op.blur !== undefined) hmOpts.blur = op.blur
            if (op.max !== undefined) hmOpts.max = op.max
            this.applyHeatmap(op.points || [], hmOpts)
            break
          }
          default:
            break
        }
      }
      this.markerCount = this._markers.size
    },

    runTransientCommands (cmds) {
      for (const cmd of cmds) {
        if (cmd.command === 'fitBounds') {
          this.fitBounds(cmd.layer || null, cmd.padding || 32)
        }
      }
    },

    upsertMarker (marker) {
      if (!marker || !marker.name || !this._map) return
      const name = marker.name
      const prevMeta = this._markerMeta.get(name)
      const layerName = marker.layer || 'Default'
      const targetGroup = this.ensureOverlayGroup(layerName)

      // Remove from previous group if layer changed
      if (this._markers.has(name) && prevMeta && prevMeta.layer !== layerName) {
        const oldLayer = this._markers.get(name)
        const oldGroup = this._overlayGroups[prevMeta.layer]
        if (oldGroup) oldGroup.removeLayer(oldLayer)
        this._markers.delete(name)
      }

      const icon = createMarkerIcon(L, marker)
      let leafletMarker = this._markers.get(name)

      if (leafletMarker) {
        leafletMarker.setLatLng([marker.lat, marker.lng])
        leafletMarker.setIcon(icon)
        if (leafletMarker.dragging) {
          if (marker.draggable) leafletMarker.dragging.enable()
          else leafletMarker.dragging.disable()
        }
      } else {
        leafletMarker = L.marker([marker.lat, marker.lng], {
          icon,
          draggable: Boolean(marker.draggable)
        })
        leafletMarker.on('click', () => {
          if (this.props.emitMarkerClick !== false) {
            const meta = this._markerMeta.get(name) || marker
            this.emitEvent('marker-click', {
              name,
              lat: meta.lat,
              lng: meta.lng,
              layer: meta.layer,
              data: meta.data
            })
          }
        })
        leafletMarker.on('dragend', (e) => {
          const pos = e.target.getLatLng()
          const meta = this._markerMeta.get(name) || marker
          meta.lat = Number(pos.lat.toFixed(6))
          meta.lng = Number(pos.lng.toFixed(6))
          this._markerMeta.set(name, meta)
          this.emitEvent('marker-drag', {
            name,
            lat: meta.lat,
            lng: meta.lng,
            layer: meta.layer,
            data: meta.data
          })
        })
        leafletMarker.addTo(targetGroup)
        this._markers.set(name, leafletMarker)
      }

      if (marker.popup !== undefined) {
        if (leafletMarker.getPopup()) leafletMarker.setPopupContent(marker.popup)
        else leafletMarker.bindPopup(marker.popup)
      } else if (leafletMarker.getPopup()) {
        leafletMarker.unbindPopup()
      }

      if (marker.tooltip !== undefined) {
        if (leafletMarker.getTooltip()) leafletMarker.setTooltipContent(marker.tooltip)
        else leafletMarker.bindTooltip(marker.tooltip)
      } else if (leafletMarker.getTooltip()) {
        leafletMarker.unbindTooltip()
      }

      this._markerMeta.set(name, Object.assign({}, marker))
    },

    upsertShape (shape) {
      if (!shape || !shape.name || !shape.type || !this._map) return
      const name = shape.name
      const prevMeta = this._shapeMeta.get(name)
      if (this._shapes.has(name)) {
        const old = this._shapes.get(name)
        const oldGroup = this._overlayGroups[prevMeta?.layer || 'Default']
        if (oldGroup) oldGroup.removeLayer(old)
        this._shapes.delete(name)
      }

      const style = {}
      if (shape.color !== undefined) style.color = shape.color
      if (shape.fillColor !== undefined) style.fillColor = shape.fillColor
      if (shape.fillOpacity !== undefined) style.fillOpacity = shape.fillOpacity
      if (shape.weight !== undefined) style.weight = shape.weight
      if (shape.opacity !== undefined) style.opacity = shape.opacity
      if (shape.dashArray !== undefined) style.dashArray = shape.dashArray

      let layer = null
      if (shape.type === 'circle') {
        layer = L.circle([shape.lat, shape.lng], Object.assign({ radius: shape.radius }, style))
      } else if (shape.type === 'polygon') {
        layer = L.polygon(shape.points, style)
      } else if (shape.type === 'polyline') {
        layer = L.polyline(shape.points, style)
      } else if (shape.type === 'rectangle') {
        layer = L.rectangle(shape.bounds, style)
      } else if (shape.type === 'geojson') {
        layer = L.geoJSON(shape.geojson, {
          style: () => style
        })
      }

      if (!layer) return

      if (shape.popup !== undefined) layer.bindPopup(shape.popup)
      if (shape.tooltip !== undefined) layer.bindTooltip(shape.tooltip)
      layer.on('click', () => {
        if (this.props.emitMarkerClick !== false) {
          this.emitEvent('shape-click', {
            name,
            type: shape.type,
            layer: shape.layer || 'Default',
            data: shape.data
          })
        }
      })

      const group = this.ensureOverlayGroup(shape.layer || 'Default')
      layer.addTo(group)
      this._shapes.set(name, layer)
      this._shapeMeta.set(name, Object.assign({}, shape))
    },

    upsertTrack (track) {
      if (!track || !track.name || !Array.isArray(track.points) || !this._map) return
      const name = track.name
      const layerName = track.layer || 'Default'
      const prevMeta = this._trackMeta.get(name)

      if (this._tracks.has(name) && prevMeta && prevMeta.layer !== layerName) {
        const old = this._tracks.get(name)
        const oldGroup = this._overlayGroups[prevMeta.layer]
        if (oldGroup) oldGroup.removeLayer(old)
        this._tracks.delete(name)
      }

      let poly = this._tracks.get(name)
      if (poly) {
        poly.setLatLngs(track.points)
        if (track.color) poly.setStyle({ color: track.color })
      } else {
        poly = L.polyline(track.points, {
          color: track.color || '#2196F3',
          weight: 2.5,
          opacity: 0.75,
          dashArray: '6, 4'
        })
        const group = this.ensureOverlayGroup(layerName)
        poly.addTo(group)
        this._tracks.set(name, poly)
      }
      this._trackMeta.set(name, { name, layer: layerName, color: track.color, points: track.points })
    },

    clearTracks (name = null) {
      if (name) {
        const poly = this._tracks.get(name)
        const meta = this._trackMeta.get(name)
        if (poly && meta && this._overlayGroups[meta.layer]) {
          this._overlayGroups[meta.layer].removeLayer(poly)
        }
        this._tracks.delete(name)
        this._trackMeta.delete(name)
        return
      }
      for (const [k, poly] of this._tracks.entries()) {
        const meta = this._trackMeta.get(k)
        if (meta && this._overlayGroups[meta.layer]) {
          this._overlayGroups[meta.layer].removeLayer(poly)
        }
      }
      this._tracks.clear()
      this._trackMeta.clear()
    },

    removeItem (name, keepTrack = false) {
      if (this._markers.has(name)) {
        const m = this._markers.get(name)
        const meta = this._markerMeta.get(name)
        if (meta && this._overlayGroups[meta.layer]) {
          this._overlayGroups[meta.layer].removeLayer(m)
        }
        this._markers.delete(name)
        this._markerMeta.delete(name)
      }
      if (this._shapes.has(name)) {
        const s = this._shapes.get(name)
        const meta = this._shapeMeta.get(name)
        if (meta && this._overlayGroups[meta.layer]) {
          this._overlayGroups[meta.layer].removeLayer(s)
        }
        this._shapes.delete(name)
        this._shapeMeta.delete(name)
      }
      if (!keepTrack && this._tracks.has(name)) {
        this.clearTracks(name)
      }
    },

    applyHeatmap (points, options = {}) {
      if (!this._heatmapLayer || !this._map) return
      this._heatmapPoints = Array.isArray(points) ? points : []
      if (Object.keys(options).length > 0) {
        this._heatmapLayer.setOptions(options)
      }
      this._heatmapLayer.setLatLngs(this._heatmapPoints)
      if (this._heatmapPoints.length > 0) {
        if (!this._map.hasLayer(this._heatmapLayer)) {
          this._heatmapLayer.addTo(this._map)
        }
      } else if (this._map.hasLayer(this._heatmapLayer)) {
        this._map.removeLayer(this._heatmapLayer)
      }
      this.rebuildLayerControl()
    },

    fitBounds (targetLayer = null, padding = 32) {
      if (!this._map) return
      const bounds = L.latLngBounds([])
      const extendFromLayer = (layer) => {
        if (!layer) return
        if (typeof layer.getBounds === 'function') {
          const b = layer.getBounds()
          if (b && b.isValid()) bounds.extend(b)
        } else if (typeof layer.getLatLng === 'function') {
          bounds.extend(layer.getLatLng())
        }
      }

      if (targetLayer) {
        const group = this._overlayGroups[targetLayer]
        if (group && typeof group.getLayers === 'function') {
          group.getLayers().forEach(extendFromLayer)
        }
      } else {
        this._markers.forEach(extendFromLayer)
        this._shapes.forEach(extendFromLayer)
        this._tracks.forEach(extendFromLayer)
        if (this._heatmapPoints.length > 0) {
          this._heatmapPoints.forEach(pt => bounds.extend([pt[0], pt[1]]))
        }
      }

      if (bounds.isValid()) {
        this._map.fitBounds(bounds, { padding: [padding, padding], maxZoom: 16 })
      }
    },

    // --- Lightweight built-in interactive draw tools ---
    toggleDrawMode (mode) {
      if (this.drawMode === mode) {
        this.cancelDraw()
        return
      }
      this.cancelDraw()
      this.drawMode = mode
      this.drawPoints = []
      if (this._map) {
        this._map.getContainer().style.cursor = 'crosshair'
        this._map.doubleClickZoom.disable()
      }
    },

    cancelDraw () {
      this.drawMode = null
      this.drawPoints = []
      if (this._drawPreviewLayer && this._map) {
        this._map.removeLayer(this._drawPreviewLayer)
        this._drawPreviewLayer = null
      }
      if (this._map) {
        this._map.getContainer().style.cursor = ''
        this._map.doubleClickZoom.enable()
      }
    },

    handleDrawClick (latlng) {
      const pt = [Number(latlng.lat.toFixed(6)), Number(latlng.lng.toFixed(6))]
      if (this.drawMode === 'marker') {
        this.drawCounter += 1
        const item = {
          name: `drawn-pin-${Date.now()}-${this.drawCounter}`,
          type: 'marker',
          lat: pt[0],
          lng: pt[1],
          iconShape: 'pin',
          iconColor: '#E91E63',
          layer: 'Drawn',
          tooltip: 'Drawn pin'
        }
        this.upsertMarker(item)
        this.markerCount = this._markers.size
        this.emitEvent('draw', { item })
        this.cancelDraw()
        return
      }

      if (this.drawMode === 'circle') {
        if (this.drawPoints.length === 0) {
          this.drawPoints = [pt]
          this.updateDrawPreview(latlng)
        } else {
          const center = L.latLng(this.drawPoints[0][0], this.drawPoints[0][1])
          const radius = Math.round(center.distanceTo(latlng))
          this.drawCounter += 1
          const item = {
            name: `drawn-circle-${Date.now()}-${this.drawCounter}`,
            type: 'circle',
            lat: this.drawPoints[0][0],
            lng: this.drawPoints[0][1],
            radius: Math.max(10, radius),
            color: '#E91E63',
            fillOpacity: 0.2,
            layer: 'Drawn'
          }
          this.upsertShape(item)
          this.emitEvent('draw', { item })
          this.cancelDraw()
        }
        return
      }

      if (this.drawMode === 'polyline' || this.drawMode === 'polygon') {
        this.drawPoints.push(pt)
        this.updateDrawPreview(latlng)
      }
    },

    updateDrawPreview (cursorLatLng) {
      if (!this._map || this.drawPoints.length === 0) return
      if (this._drawPreviewLayer) {
        this._map.removeLayer(this._drawPreviewLayer)
        this._drawPreviewLayer = null
      }
      const cursorPt = [cursorLatLng.lat, cursorLatLng.lng]
      if (this.drawMode === 'circle') {
        const center = L.latLng(this.drawPoints[0][0], this.drawPoints[0][1])
        const radius = center.distanceTo(cursorLatLng)
        this._drawPreviewLayer = L.circle(center, {
          radius,
          color: '#E91E63',
          dashArray: '5, 5',
          fillOpacity: 0.15
        }).addTo(this._map)
      } else if (this.drawMode === 'polyline') {
        this._drawPreviewLayer = L.polyline([...this.drawPoints, cursorPt], {
          color: '#E91E63',
          dashArray: '5, 5'
        }).addTo(this._map)
      } else if (this.drawMode === 'polygon') {
        this._drawPreviewLayer = L.polygon([...this.drawPoints, cursorPt], {
          color: '#E91E63',
          dashArray: '5, 5',
          fillOpacity: 0.15
        }).addTo(this._map)
      }
    },

    finishDraw () {
      if (this.drawMode === 'polyline' && this.drawPoints.length >= 2) {
        this.drawCounter += 1
        const item = {
          name: `drawn-line-${Date.now()}-${this.drawCounter}`,
          type: 'polyline',
          points: this.drawPoints.slice(),
          color: '#E91E63',
          weight: 3,
          layer: 'Drawn'
        }
        this.upsertShape(item)
        this.emitEvent('draw', { item })
      } else if (this.drawMode === 'polygon' && this.drawPoints.length >= 3) {
        this.drawCounter += 1
        const item = {
          name: `drawn-poly-${Date.now()}-${this.drawCounter}`,
          type: 'polygon',
          points: this.drawPoints.slice(),
          color: '#E91E63',
          fillOpacity: 0.2,
          layer: 'Drawn'
        }
        this.upsertShape(item)
        this.emitEvent('draw', { item })
      }
      this.cancelDraw()
    },

    emitEvent (event, payload) {
      if (!this.$socket) return
      this.$socket.emit('ui-map:event', this.id, {
        event,
        topic: `ui-map/${event}`,
        payload
      })
    }
  }
}
</script>

<style>
.ui-map-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 220px;
  border-radius: 6px;
  overflow: hidden;
  position: relative;
  background: rgba(128, 128, 128, 0.08);
}

.ui-map-disabled {
  opacity: 0.55;
  pointer-events: none;
}

.ui-map-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 0.85rem;
  font-weight: 600;
  border-bottom: 1px solid rgba(128, 128, 128, 0.2);
}

.ui-map-counts {
  font-size: 0.75rem;
  font-weight: 500;
  opacity: 0.72;
}

.ui-map-viewport {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  min-height: 200px;
  isolation: isolate;
}

.ui-map-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
}

/* Guard against Vuetify global img max-width breaking Leaflet tiles */
.ui-map-container .leaflet-container img {
  max-width: none !important;
  max-height: none !important;
}

/* Keep Leaflet controls beneath Dashboard 2 app bar and navigation drawers */
.ui-map-container .leaflet-top,
.ui-map-container .leaflet-bottom {
  z-index: 10 !important;
}

.ui-map-container .leaflet-pane {
  z-index: 2;
}

.ui-map-container .leaflet-overlay-pane {
  z-index: 4;
}

.ui-map-container .leaflet-marker-pane {
  z-index: 6;
}

.ui-map-container .leaflet-tooltip-pane {
  z-index: 7;
}

.ui-map-container .leaflet-popup-pane {
  z-index: 8;
}

/* Custom inline SVG markers */
.ui-map-div-icon {
  background: transparent !important;
  border: none !important;
}

.ui-map-marker-inner {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35));
}

.ui-map-marker-inner svg {
  display: block;
  width: 100%;
  height: 100%;
}

.ui-map-mdi {
  position: absolute;
  line-height: 1;
  pointer-events: none;
}

.ui-map-mdi-pin {
  top: 7px;
}

.ui-map-pulse {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2.5px solid #2196f3;
  animation: ui-map-pulse-ring 1.6s ease-out infinite;
  pointer-events: none;
}

.ui-map-pulse-pin {
  inset: auto;
  width: 22px;
  height: 22px;
  bottom: -10px;
  left: 50%;
  transform: translateX(-50%);
}

@keyframes ui-map-pulse-ring {
  0% {
    opacity: 0.9;
    transform: scale(0.65);
  }
  100% {
    opacity: 0;
    transform: scale(1.9);
  }
}

.ui-map-pulse-pin {
  animation-name: ui-map-pulse-ring-pin;
}

@keyframes ui-map-pulse-ring-pin {
  0% {
    opacity: 0.9;
    transform: translateX(-50%) scale(0.5);
  }
  100% {
    opacity: 0;
    transform: translateX(-50%) scale(2.1);
  }
}

/* HUD Controls */
.ui-map-hud-right {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}

.ui-map-draw-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  max-width: 190px;
}

.ui-map-hud-btn {
  background: rgba(255, 255, 255, 0.92);
  color: #1e293b;
  border: 1px solid rgba(0, 0, 0, 0.22);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);
  transition: background 0.15s, color 0.15s;
}

.ui-map-hud-btn:hover {
  background: #ffffff;
}

.ui-map-hud-btn.active {
  background: #2196f3;
  color: #ffffff;
  border-color: #1976d2;
}

.ui-map-hud-btn.finish {
  background: #4caf50;
  color: #ffffff;
  border-color: #388e3c;
}

.ui-map-hud-btn.cancel {
  background: #f44336;
  color: #ffffff;
  border-color: #d32f2f;
}

.ui-map-draw-hint {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 12;
  background: rgba(15, 23, 42, 0.86);
  color: #ffffff;
  padding: 4px 10px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  pointer-events: none;
}

.ui-map-coords {
  position: absolute;
  bottom: 24px;
  left: 10px;
  z-index: 12;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  padding: 2px 7px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  pointer-events: none;
}
</style>
