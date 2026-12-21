import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
    createD2PlaywrightTest,
    openTwoClients
} from '@cgjgh/node-red-dashboard-2-test-kit/playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const test = createD2PlaywrightTest({
    cwd: path.resolve(__dirname, '..'),
    flowFile: 'examples/demo-flow.json',
    dashboardPath: '/dashboard'
})

test('renders ui-map across two isolated browser clients', async ({ browser, dashboard }) => {
    const clients = await openTwoClients(browser, dashboard.dashboardUrl)
    try {
        await clients.pageA.waitForSelector('.ui-map-container', { timeout: 15000 })
        await clients.pageB.waitForSelector('.ui-map-container', { timeout: 15000 })
        await test.expect(clients.pageA.locator('.ui-map-canvas')).toBeVisible()
        await test.expect(clients.pageB.locator('.ui-map-canvas')).toBeVisible()
    } finally {
        await clients.close()
    }
})
