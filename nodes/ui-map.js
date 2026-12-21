const {
  createInitialState,
  applyMessage,
  getSummary
} = require('../lib/mapState')

const DYNAMIC_PROPS = [
  'label',
  'baseLayer',
  'customTileUrl',
  'customTileAttribution',
  'wmsLayers',
  'cluster',
  'showLayerControl',
  'showScale',
  'showCoords',
  'showFitButton',
  'enableDraw',
  'autoTrack',
  'maxTrackPoints',
  'allowRawHtml'
]

module.exports = function (RED) {
  function UIMapNode (config) {
    RED.nodes.createNode(this, config)
    const node = this

    const group = RED.nodes.getNode(config.group)
    if (!group) {
      node.warn('ui-map is not assigned to a valid Dashboard 2.0 group')
      return
    }
    const base = group.getBase()
    if (!base) {
      node.warn('ui-map could not resolve Dashboard 2.0 ui-base node')
      return
    }

    const mapState = createInitialState(config)

    const updateStatus = () => {
      const s = getSummary(mapState)
      const parts = []
      if (s.markers > 0) parts.push(`${s.markers}m`)
      if (s.shapes > 0) parts.push(`${s.shapes}s`)
      if (s.tracks > 0) parts.push(`${s.tracks}t`)
      if (s.heatmap > 0) parts.push(`${s.heatmap}h`)
      if (parts.length === 0) {
        node.status({ fill: 'grey', shape: 'ring', text: 'empty' })
      } else {
        node.status({ fill: 'blue', shape: 'dot', text: parts.join(' ') })
      }
    }

    const persistSnapshot = () => {
      if (base.stores?.data?.save) {
        base.stores.data.save(base, node, { payload: mapState })
      }
    }

    const getDynamicOption = (key, fallback) => {
      if (base.stores?.state?.getProperty) {
        const dyn = base.stores.state.getProperty(node.id, key)
        if (dyn !== undefined) return dyn
      }
      return fallback
    }

    // Seed datastore immediately so initial client loads get the configured view/layer
    persistSnapshot()
    updateStatus()

    const evts = {
      onInput: function (msg, send) {
        if (!msg || typeof msg !== 'object') return

        // Handle dynamic runtime property updates via msg.ui_update
        if (msg.ui_update && typeof msg.ui_update === 'object' && base.stores?.state?.set) {
          for (const prop of DYNAMIC_PROPS) {
            if (Object.prototype.hasOwnProperty.call(msg.ui_update, prop) && msg.ui_update[prop] !== undefined) {
              base.stores.state.set(base, node, msg, prop, msg.ui_update[prop])
              if (prop === 'baseLayer') {
                mapState.baseLayer = msg.ui_update[prop]
              } else if (prop === 'maxTrackPoints') {
                const n = Number(msg.ui_update[prop])
                if (Number.isFinite(n) && n > 0) mapState.maxTrackPoints = Math.floor(n)
              }
            }
          }
        }

        const options = {
          autoTrack: Boolean(getDynamicOption('autoTrack', config.autoTrack)),
          allowRawHtml: Boolean(getDynamicOption('allowRawHtml', config.allowRawHtml)),
          maxTrackPoints: Number(getDynamicOption('maxTrackPoints', config.maxTrackPoints)) || mapState.maxTrackPoints
        }

        const result = applyMessage(mapState, msg, options)
        const isClientConstrained = Array.isArray(base.acceptsClientConfig) && base.acceptsClientConfig.includes(node.type)
        const isClientScoped = isClientConstrained && Boolean(msg._client && (msg._client.socketId || msg._client.socketid || msg._client.user))

        if (result.changed && !isClientScoped) {
          persistSnapshot()
          updateStatus()
        }

        // Attach compact delta ops onto msg so Dashboard 2's automatic emit('msg-input:<id>', msg)
        // updates connected browsers without double-emitting or retransmitting the entire map state.
        if (result.ops.length > 0 || result.transientCommands.length > 0) {
          msg._uiMap = {
            ops: result.ops,
            transientCommands: result.transientCommands,
            summary: result.summary
          }
        }

        if (config.passthru) {
          send(msg)
        }
      },

      onSocket: {
        'ui-map:event': function (conn, id, eventMsg) {
          if (id !== node.id || !eventMsg || typeof eventMsg !== 'object') return

          const payload = eventMsg.payload && typeof eventMsg.payload === 'object'
            ? Object.assign({}, eventMsg.payload)
            : {}
          const eventType = eventMsg.event || payload.event || 'event'
          const outMsg = {
            topic: eventMsg.topic || `ui-map/${eventType}`,
            payload: Object.assign({}, payload, { event: eventType })
          }

          // Attach client metadata if available
          const clientMeta = {}
          if (conn && conn.id) clientMeta.socketId = conn.id
          if (conn && conn._user) clientMeta.user = conn._user
          if (Object.keys(clientMeta).length > 0) {
            outMsg._client = clientMeta
          }

          let stateUpdated = false
          let syncOps = []

          if (eventType === 'marker-drag' && payload.name) {
            const existing = mapState.markers[payload.name]
            const lat = Number(payload.lat)
            const lng = Number(payload.lng)
            if (existing && Number.isFinite(lat) && Number.isFinite(lng)) {
              existing.lat = lat
              existing.lng = lng
              stateUpdated = true
              syncOps.push({ op: 'marker', marker: existing })
            }
          } else if (eventType === 'draw' && payload.item && typeof payload.item === 'object') {
            const applyRes = applyMessage(mapState, { payload: payload.item }, {
              autoTrack: Boolean(getDynamicOption('autoTrack', config.autoTrack)),
              allowRawHtml: Boolean(getDynamicOption('allowRawHtml', config.allowRawHtml)),
              maxTrackPoints: Number(getDynamicOption('maxTrackPoints', config.maxTrackPoints)) || mapState.maxTrackPoints
            })
            if (applyRes.changed) {
              stateUpdated = true
              syncOps = applyRes.ops
              if (applyRes.ops[0]?.marker) outMsg.payload.item = applyRes.ops[0].marker
              if (applyRes.ops[0]?.shape) outMsg.payload.item = applyRes.ops[0].shape
            }
          } else if (eventType === 'layer-change' && typeof payload.baseLayer === 'string') {
            mapState.baseLayer = payload.baseLayer
            stateUpdated = true
          } else if (eventType === 'view' && payload.lat !== undefined && payload.lng !== undefined) {
            const lat = Number(payload.lat)
            const lng = Number(payload.lng)
            const zoom = Number(payload.zoom)
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              mapState.view = {
                lat,
                lng,
                zoom: Number.isFinite(zoom) ? zoom : mapState.view.zoom
              }
              stateUpdated = true
            }
          }

          if (stateUpdated) {
            persistSnapshot()
            updateStatus()
            if (syncOps.length > 0 && typeof base.emit === 'function') {
              base.emit('msg-input:' + node.id, { _uiMap: { ops: syncOps, transientCommands: [] } }, node, [conn.id])
            }
          }

          node.send(outMsg)
        }
      }
    }

    group.register(node, config, evts)

    node.on('close', function () {
      mapState.markers = {}
      mapState.shapes = {}
      mapState.tracks = {}
      mapState.heatmap = []
    })
  }

  RED.nodes.registerType('ui-map', UIMapNode)
}
