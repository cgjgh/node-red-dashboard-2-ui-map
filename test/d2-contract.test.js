'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { createWidgetHarness } = require('@cgjgh/node-red-dashboard-2-test-kit/server')
const { assertValidD2Package } = require('@cgjgh/node-red-dashboard-2-test-kit/bundle')
const registerNode = require('../nodes/ui-map.js')

describe('ui-map Dashboard 2.0 contract', () => {
    it('seeds datastore, applies marker upserts, handles ui_update, and persists on redeploy', () => {
        const h1 = createWidgetHarness(registerNode, 'ui-map', {
            id: 'map-1',
            label: 'Fleet Map',
            lat: 41.88,
            lng: -87.63,
            zoom: 10,
            passthru: true
        })

        const initial = h1.datastore.get('map-1')
        assert.ok(initial && initial.payload, 'Initial snapshot should be seeded in datastore')

        // Upsert a marker and update baseLayer dynamically
        h1.input({
            payload: { name: 'truck-1', lat: 41.89, lng: -87.62, color: '#2563eb' },
            ui_update: { baseLayer: 'osm', autoTrack: true }
        })
        assert.equal(h1.sent.length, 1)
        assert.ok(h1.sent[0]._uiMap && h1.sent[0]._uiMap.ops.length > 0)
        assert.equal(h1.base.stores.state.getProperty('map-1', 'baseLayer'), 'osm')
        assert.equal(h1.datastore.get('map-1').payload.markers['truck-1'].lat, 41.89)

        // Socket event emits downstream with _client metadata
        const alice = h1.connectClient({ id: 'sock-A', user: { username: 'alice' } })
        alice.emitSocket('ui-map:event', { event: 'layer-change', baseLayer: 'satellite' })
        assert.equal(h1.sent.length, 2)
        assert.equal(h1.sent[1].payload.event, 'layer-change')
        assert.equal(h1.sent[1]._client.socketId, 'sock-A')

        // Redeploy cleanly without errors
        const h2 = h1.redeploy()
        assert.ok(h2.datastore.get('map-1'))
        h2.close()
    })

    it('passes assertValidD2Package()', () => {
        const summary = assertValidD2Package(path.resolve(__dirname, '..'))
        assert.equal(summary.valid, true)
        assert.equal(summary.widgets[0].component, 'UIMap')
    })
})
