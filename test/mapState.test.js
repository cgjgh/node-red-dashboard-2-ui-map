'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  createInitialState,
  sanitizeHtml,
  normalizeLatLng,
  applyMessage
} = require('../lib/mapState')

describe('createInitialState', () => {
  it('applies defaults when config is empty', () => {
    const state = createInitialState()
    assert.deepEqual(state.markers, {})
    assert.deepEqual(state.shapes, {})
    assert.deepEqual(state.tracks, {})
    assert.deepEqual(state.heatmap, [])
    assert.equal(state.view.lat, 37.7749)
    assert.equal(state.view.lng, -122.4194)
    assert.equal(state.view.zoom, 12)
    assert.equal(state.baseLayer, 'auto')
    assert.equal(state.maxTrackPoints, 100)
  })

  it('respects valid numeric string config values', () => {
    const state = createInitialState({
      lat: '51.5074',
      lng: '-0.1278',
      zoom: '10',
      baseLayer: 'carto-dark',
      maxTrackPoints: '25'
    })
    assert.equal(state.view.lat, 51.5074)
    assert.equal(state.view.lng, -0.1278)
    assert.equal(state.view.zoom, 10)
    assert.equal(state.baseLayer, 'carto-dark')
    assert.equal(state.maxTrackPoints, 25)
  })
})

describe('normalizeLatLng', () => {
  it('accepts lng, lon, numeric strings, and tuple arrays', () => {
    assert.deepEqual(normalizeLatLng({ lat: 10, lng: 20 }), { lat: 10, lng: 20 })
    assert.deepEqual(normalizeLatLng({ lat: 10, lon: 20 }), { lat: 10, lng: 20 })
    assert.deepEqual(normalizeLatLng({ lat: '37.5', lon: '-122.1' }), { lat: 37.5, lng: -122.1 })
    assert.deepEqual(normalizeLatLng([48.85, 2.35]), { lat: 48.85, lng: 2.35 })
  })

  it('rejects NaN, missing values, and out-of-range coordinates', () => {
    assert.equal(normalizeLatLng({ lat: 91, lng: 0 }), null)
    assert.equal(normalizeLatLng({ lat: -91, lng: 0 }), null)
    assert.equal(normalizeLatLng({ lat: 0, lng: 181 }), null)
    assert.equal(normalizeLatLng({ lat: 0, lng: -181 }), null)
    assert.equal(normalizeLatLng({ lat: 'abc', lng: 10 }), null)
    assert.equal(normalizeLatLng({ lat: 10 }), null)
    assert.equal(normalizeLatLng(null), null)
  })
})

describe('sanitizeHtml', () => {
  it('strips script tags, iframe tags, inline handlers, and javascript URIs', () => {
    const dirty = '<b>Truck 1</b><script>alert(1)</script><iframe src="https://evil"></iframe><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">click</a>'
    const clean = sanitizeHtml(dirty)
    assert.ok(clean.includes('<b>Truck 1</b>'))
    assert.ok(!/script/i.test(clean))
    assert.ok(!/iframe/i.test(clean))
    assert.ok(!/onerror/i.test(clean))
    assert.ok(!/javascript:/i.test(clean))
  })
})

describe('applyMessage - markers & tracks', () => {
  it('upserts markers using lon or lng and sanitizes popup/tooltip', () => {
    const state = createInitialState()
    const res = applyMessage(state, {
      payload: {
        name: 'truck-1',
        lat: 37.78,
        lon: -122.41,
        iconShape: 'arrow',
        iconColor: '#ff5722',
        bearing: 450,
        pulse: true,
        popup: '<b>Live</b><script>bad()</script>',
        tooltip: 'Truck 1',
        layer: 'Fleet',
        data: { speed: 42 }
      }
    })
    assert.equal(res.changed, true)
    assert.equal(res.summary.markers, 1)
    const m = state.markers['truck-1']
    assert.equal(m.lat, 37.78)
    assert.equal(m.lng, -122.41)
    assert.equal(m.iconShape, 'arrow')
    assert.equal(m.bearing, 90)
    assert.equal(m.pulse, true)
    assert.equal(m.layer, 'Fleet')
    assert.equal(m.popup, '<b>Live</b>')
    assert.deepEqual(m.data, { speed: 42 })
  })

  it('preserves raw HTML when allowRawHtml option is true', () => {
    const state = createInitialState()
    applyMessage(state, {
      payload: { name: 'raw', lat: 1, lng: 2, popup: '<div onclick="x()">ok</div>' }
    }, { allowRawHtml: true })
    assert.equal(state.markers.raw.popup, '<div onclick="x()">ok</div>')
  })

  it('auto-generates marker names when omitted and ignores invalid coordinates', () => {
    const state = createInitialState()
    const res = applyMessage(state, {
      payload: [
        { lat: 1, lng: 2 },
        { lat: 999, lng: 2 },
        { lat: 3, lng: 4 }
      ]
    })
    assert.equal(res.summary.markers, 2)
    assert.equal(res.ops.length, 2)
  })

  it('caps track history in FIFO order and deduplicates consecutive identical positions', () => {
    const state = createInitialState({ maxTrackPoints: 3 })
    applyMessage(state, { payload: { name: 'v1', lat: 10, lng: 10, track: true } })
    applyMessage(state, { payload: { name: 'v1', lat: 10, lng: 10, track: true } })
    applyMessage(state, { payload: { name: 'v1', lat: 11, lng: 11, track: true } })
    applyMessage(state, { payload: { name: 'v1', lat: 12, lng: 12, track: true } })
    applyMessage(state, { payload: { name: 'v1', lat: 13, lng: 13, track: true } })

    assert.deepEqual(state.tracks.v1, [
      [11, 11],
      [12, 12],
      [13, 13]
    ])
  })

  it('respects autoTrack option unless explicitly overridden to false', () => {
    const state = createInitialState()
    applyMessage(state, { payload: { name: 'a', lat: 1, lng: 1 } }, { autoTrack: true })
    applyMessage(state, { payload: { name: 'b', lat: 2, lng: 2, track: false } }, { autoTrack: true })
    assert.equal(state.tracks.a.length, 1)
    assert.equal(state.tracks.b, undefined)
  })

  it('deletes marker and its track when deleted: true', () => {
    const state = createInitialState()
    applyMessage(state, { payload: { name: 'v1', lat: 10, lng: 10, track: true } })
    const res = applyMessage(state, { payload: { name: 'v1', deleted: true } })
    assert.equal(res.changed, true)
    assert.equal(state.markers.v1, undefined)
    assert.equal(state.tracks.v1, undefined)
    assert.equal(res.ops[0].op, 'delete')
  })
})

describe('applyMessage - shapes', () => {
  it('supports circle, polygon, polyline, rectangle, and geojson', () => {
    const state = createInitialState()
    const res = applyMessage(state, {
      payload: [
        { name: 'c1', type: 'circle', lat: 37.7, lng: -122.4, radius: 500, layer: 'Zones' },
        { name: 'p1', type: 'polygon', points: [[37.7, -122.4], [37.8, -122.4], [37.8, -122.3]], layer: 'Zones' },
        { name: 'l1', type: 'polyline', points: [[37.7, -122.4], [37.8, -122.3]] },
        { name: 'r1', type: 'rectangle', bounds: [[37.7, -122.4], [37.75, -122.35]] },
        {
          name: 'g1',
          type: 'geojson',
          geojson: { type: 'Point', coordinates: [-122.4, 37.7] }
        }
      ]
    })
    assert.equal(res.summary.shapes, 5)
    assert.equal(state.shapes.c1.radius, 500)
    assert.equal(state.shapes.p1.points.length, 3)
    assert.equal(state.shapes.l1.points.length, 2)
    assert.equal(state.shapes.r1.bounds.length, 2)
    assert.equal(state.shapes.g1.geojson.type, 'Point')
  })

  it('rejects invalid shapes', () => {
    const state = createInitialState()
    const res = applyMessage(state, {
      payload: [
        { name: 'bad-circle', type: 'circle', lat: 10, lng: 10, radius: -5 },
        { name: 'bad-poly', type: 'polygon', points: [[1, 1], [2, 2]] },
        { name: 'bad-rect', type: 'rectangle', bounds: [[1, 1]] }
      ]
    })
    assert.equal(res.changed, false)
    assert.equal(res.summary.shapes, 0)
  })
})

describe('applyMessage - commands', () => {
  it('handles layer-scoped clear and full clear', () => {
    const state = createInitialState()
    applyMessage(state, {
      payload: [
        { name: 'm1', lat: 1, lng: 1, layer: 'A', track: true },
        { name: 'm2', lat: 2, lng: 2, layer: 'B', track: true },
        { name: 's1', type: 'circle', lat: 1, lng: 1, radius: 100, layer: 'A' },
        { command: 'setHeatmap', points: [[1, 1, 0.8]] }
      ]
    })
    applyMessage(state, { payload: { command: 'clear', layer: 'A' } })
    assert.equal(state.markers.m1, undefined)
    assert.equal(state.tracks.m1, undefined)
    assert.equal(state.shapes.s1, undefined)
    assert.ok(state.markers.m2)
    assert.equal(state.heatmap.length, 1)

    applyMessage(state, { command: 'clear' })
    assert.equal(Object.keys(state.markers).length, 0)
    assert.equal(state.heatmap.length, 0)
  })

  it('handles clearTracks, flyTo, setLayer, setHeatmap, and fitBounds', () => {
    const state = createInitialState()
    applyMessage(state, {
      payload: [
        { name: 't1', lat: 1, lng: 1, track: true },
        { name: 't2', lat: 2, lng: 2, track: true }
      ]
    })
    applyMessage(state, { payload: { command: 'clearTracks', name: 't1' } })
    assert.equal(state.tracks.t1, undefined)
    assert.ok(state.tracks.t2)

    const flyRes = applyMessage(state, { payload: { command: 'flyTo', lat: 40.7, lon: -74.0, zoom: 11 } })
    assert.deepEqual(state.view, { lat: 40.7, lng: -74.0, zoom: 11 })
    assert.equal(flyRes.ops[0].op, 'flyTo')

    applyMessage(state, { payload: { command: 'setLayer', layer: 'satellite' } })
    assert.equal(state.baseLayer, 'satellite')

    applyMessage(state, {
      payload: {
        command: 'setHeatmap',
        points: [[40.7, -74.0, 0.9], { lat: 40.71, lon: -74.01, intensity: 0.5 }, [999, 0, 1]]
      }
    })
    assert.deepEqual(state.heatmap, [
      [40.7, -74.0, 0.9],
      [40.71, -74.01, 0.5]
    ])

    const fitRes = applyMessage(state, { payload: { command: 'fitBounds', layer: 'Fleet', padding: 40 } })
    assert.equal(fitRes.changed, false)
    assert.deepEqual(fitRes.transientCommands, [{ command: 'fitBounds', layer: 'Fleet', padding: 40 }])
  })
})
