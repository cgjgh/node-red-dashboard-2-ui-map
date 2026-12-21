import { describe, it, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { createStore } from 'vuex'
import { mountD2Widget } from '@cgjgh/node-red-dashboard-2-test-kit/vue'
import UIMap from '../ui/components/UIMap.vue'

if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
        observe () {}
        unobserve () {}
        disconnect () {}
    }
}

if (typeof HTMLCanvasElement !== 'undefined') {
    HTMLCanvasElement.prototype.getContext = () => ({
        createLinearGradient: () => ({ addColorStop () {} }),
        fillRect () {},
        clearRect () {},
        getImageData: () => ({ data: new Uint8ClampedArray(256 * 4) }),
        putImageData () {},
        createRadialGradient: () => ({ addColorStop () {} }),
        beginPath () {},
        arc () {},
        fill () {}
    })
}

function makeMockStore () {
    return createStore({
        modules: {
            data: {
                namespaced: true,
                state: () => ({ messages: {} })
            }
        }
    })
}

let activeHandle = null
afterEach(() => {
    if (activeHandle) {
        activeHandle.unmount()
        activeHandle = null
    }
})

describe('UIMap.vue via mountD2Widget', () => {
    it('renders header label, draw controls when enabled, and reacts to setEnabled(false)', async () => {
        activeHandle = mountD2Widget(UIMap, {
            id: 'map-ui-1',
            props: {
                label: 'Operations Map',
                lat: 41.88,
                lng: -87.63,
                zoom: 10,
                enableDraw: true,
                showFitButton: true
            },
            global: {
                plugins: [makeMockStore()]
            }
        })
        await activeHandle.wrapper.vm.$nextTick()

        assert.equal(activeHandle.wrapper.find('.ui-map-title').text(), 'Operations Map')
        assert.ok(activeHandle.wrapper.find('.ui-map-draw-bar').exists())

        activeHandle.setEnabled(false)
        await activeHandle.wrapper.setProps({ state: { enabled: false } })
        assert.ok(activeHandle.wrapper.find('.ui-map-disabled').exists())
    })
})
