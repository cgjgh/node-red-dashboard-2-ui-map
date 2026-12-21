/**
 * Lightweight pure-ESM Leaflet canvas heatmap layer (no window.L globals).
 * Supports setLatLngs([[lat, lng, intensity], ...]) and configurable radius/blur/max.
 */
const DEFAULT_GRADIENT = {
  0.25: '#2196F3',
  0.5: '#00E676',
  0.75: '#FFEB3B',
  1.0: '#F44336'
}

export function createHeatmapLayer (L, initialPoints = [], options = {}) {
  const HeatmapLayer = L.Layer.extend({
    options: {
      radius: 26,
      blur: 18,
      max: 1.0,
      minOpacity: 0.08,
      gradient: DEFAULT_GRADIENT
    },

    initialize (latlngs, opts) {
      this._latlngs = Array.isArray(latlngs) ? latlngs : []
      L.setOptions(this, opts)
      this._buildPalette()
    },

    setLatLngs (latlngs) {
      this._latlngs = Array.isArray(latlngs) ? latlngs : []
      return this.redraw()
    },

    setOptions (opts) {
      L.setOptions(this, opts)
      this._buildPalette()
      this._circle = null
      return this.redraw()
    },

    onAdd (map) {
      this._map = map
      if (!this._canvas) {
        this._canvas = L.DomUtil.create('canvas', 'leaflet-heatmap-layer ui-map-heatmap-canvas')
        this._canvas.style.position = 'absolute'
        this._canvas.style.pointerEvents = 'none'
      }
      const size = map.getSize()
      this._canvas.width = size.x
      this._canvas.height = size.y
      map.getPanes().overlayPane.appendChild(this._canvas)
      map.on('moveend zoomend resize', this._reset, this)
      this._reset()
    },

    onRemove (map) {
      map.off('moveend zoomend resize', this._reset, this)
      if (this._canvas && this._canvas.parentNode) {
        this._canvas.parentNode.removeChild(this._canvas)
      }
      this._map = null
    },

    _buildPalette () {
      const gradCanvas = document.createElement('canvas')
      gradCanvas.width = 1
      gradCanvas.height = 256
      const ctx = gradCanvas.getContext('2d')
      const gradient = ctx.createLinearGradient(0, 0, 0, 256)
      const stops = this.options.gradient || DEFAULT_GRADIENT
      for (const [stop, color] of Object.entries(stops)) {
        gradient.addColorStop(Number(stop), color)
      }
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 1, 256)
      this._palette = ctx.getImageData(0, 0, 1, 256).data
    },

    _ensureBrush () {
      const r = Math.max(4, Number(this.options.radius) || 26)
      const blur = Math.max(1, Number(this.options.blur) || 18)
      const total = r + blur
      if (this._circle && this._brushRadius === total) return this._circle
      const brush = document.createElement('canvas')
      brush.width = total * 2
      brush.height = total * 2
      const ctx = brush.getContext('2d')
      ctx.shadowOffsetX = total * 2
      ctx.shadowOffsetY = total * 2
      ctx.shadowBlur = blur
      ctx.shadowColor = 'black'
      ctx.beginPath()
      ctx.arc(-total, -total, r, 0, Math.PI * 2, true)
      ctx.closePath()
      ctx.fill()
      this._circle = brush
      this._brushRadius = total
      return brush
    },

    _reset () {
      if (!this._map || !this._canvas) return
      const topLeft = this._map.containerPointToLayerPoint([0, 0])
      L.DomUtil.setPosition(this._canvas, topLeft)
      const size = this._map.getSize()
      if (this._canvas.width !== size.x) this._canvas.width = size.x
      if (this._canvas.height !== size.y) this._canvas.height = size.y
      this.redraw()
    },

    redraw () {
      if (!this._map || !this._canvas) return this
      const ctx = this._canvas.getContext('2d')
      const w = this._canvas.width
      const h = this._canvas.height
      ctx.clearRect(0, 0, w, h)
      if (!this._latlngs.length || w === 0 || h === 0) return this

      const brush = this._ensureBrush()
      const r = this._brushRadius
      const maxVal = Math.max(0.001, Number(this.options.max) || 1.0)
      const minOpacity = Math.max(0, Math.min(1, Number(this.options.minOpacity) || 0.05))
      const bounds = this._map.getBounds().pad(0.2)

      for (let i = 0; i < this._latlngs.length; i++) {
        const pt = this._latlngs[i]
        const lat = Number(pt[0])
        const lng = Number(pt[1])
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
        if (!bounds.contains([lat, lng])) continue
        const p = this._map.latLngToContainerPoint([lat, lng])
        const intensity = pt.length >= 3 && Number.isFinite(Number(pt[2])) ? Number(pt[2]) : 1
        ctx.globalAlpha = Math.max(minOpacity, Math.min(1, intensity / maxVal))
        ctx.drawImage(brush, p.x - r, p.y - r)
      }

      const image = ctx.getImageData(0, 0, w, h)
      const pixels = image.data
      const palette = this._palette
      for (let i = 3; i < pixels.length; i += 4) {
        const alpha = pixels[i]
        if (alpha === 0) continue
        const idx = alpha * 4
        pixels[i - 3] = palette[idx]
        pixels[i - 2] = palette[idx + 1]
        pixels[i - 1] = palette[idx + 2]
        pixels[i] = Math.min(220, Math.round(alpha * 0.92))
      }
      ctx.putImageData(image, 0, 0)
      ctx.globalAlpha = 1
      return this
    }
  })

  return new HeatmapLayer(initialPoints, options)
}
