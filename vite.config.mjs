import { resolve } from 'path'
import vue from '@vitejs/plugin-vue'
import { defineConfig, normalizePath } from 'vite'
import cssInjectedByJsPlugin from 'vite-plugin-css-injected-by-js'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const LIBRARY_NAME = 'ui-map'
const isDev = process.env.NODE_ENV === 'development'

const copyTargets = [
  {
    src: normalizePath(resolve(__dirname, `./ui/dist/${LIBRARY_NAME}.umd.js`)),
    dest: normalizePath(resolve(__dirname, 'resources'))
  }
]

if (isDev) {
  copyTargets.push({
    src: normalizePath(resolve(__dirname, `./ui/dist/${LIBRARY_NAME}.umd.js.map`)),
    dest: normalizePath(resolve(__dirname, 'resources'))
  })
}

export default defineConfig({
  plugins: [
    vue(),
    cssInjectedByJsPlugin(),
    viteStaticCopy({
      targets: copyTargets
    })
  ],
  build: {
    sourcemap: isDev,
    assetsInlineLimit: 100000,
    lib: {
      entry: resolve(__dirname, 'ui/index.js'),
      name: LIBRARY_NAME,
      formats: ['umd'],
      fileName: (format) => `${LIBRARY_NAME}.${format}.js`
    },
    outDir: './ui/dist',
    rollupOptions: {
      external: ['vue', 'vuex'],
      output: {
        globals: {
          vue: 'Vue',
          vuex: 'vuex'
        }
      }
    }
  }
})
